import fs from "fs/promises";
import { existsSync } from "fs";
import path from "path";
import { execFile } from "child_process";
import { promisify } from "util";

const execFileAsync = promisify(execFile);

const NGINX_SITES_AVAILABLE = "/etc/nginx/sites-available";
const NGINX_SITES_ENABLED = "/etc/nginx/sites-enabled";
const LETSENCRYPT_LIVE = "/etc/letsencrypt/live";

const PROTECTED_DOMAINS = new Set([
  "tsk05.net",
  "tskstore.net",
  "dataplugz.com",
  "data-deals.com",
  "datadgh.com",
]);

const SAFE_DOMAIN_REGEX =
  /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$/;

export function isSafeDomainName(domain: string): boolean {
  const clean = (domain || "").trim().toLowerCase();
  if (!clean || clean.length > 253) return false;
  if (!SAFE_DOMAIN_REGEX.test(clean)) return false;
  if (PROTECTED_DOMAINS.has(clean)) return false;
  for (const p of PROTECTED_DOMAINS) {
    if (clean.endsWith(`.${p}`)) return false;
  }
  return true;
}

function buildHttpNginxConfig(domain: string): string {
  return `server {
    listen 80;
    listen [::]:80;
    server_name ${domain} www.${domain};

    client_max_body_size 50M;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header X-Forwarded-Host $host;
        proxy_cache_bypass $http_upgrade;
        proxy_read_timeout 120s;
        proxy_connect_timeout 60s;
    }

    location /_next/static/ {
        alias /var/www/tskconnect/.next/static/;
        expires 365d;
        access_log off;
    }
}
`;
}

export interface ProvisionResult {
  supported: boolean;
  nginxConfigured: boolean;
  sslProvisioned: boolean;
  message: string;
  error?: string;
}

/**
 * Safely creates/enables an Nginx reverse-proxy block for a verified custom
 * storefront domain, validates with `nginx -t` (auto-rolling back on failure),
 * reloads Nginx, and runs Certbot to issue & install an SSL certificate.
 */
export async function provisionDomainNginxAndSsl(rawDomain: string): Promise<ProvisionResult> {
  const domain = rawDomain.trim().toLowerCase();

  if (!isSafeDomainName(domain)) {
    return {
      supported: true,
      nginxConfigured: false,
      sslProvisioned: false,
      message: "Domain name is protected or invalid for automated provisioning.",
      error: "Invalid or protected domain.",
    };
  }

  // Gracefully skip on local dev / serverless environments without Nginx
  if (!existsSync(NGINX_SITES_AVAILABLE) || !existsSync(NGINX_SITES_ENABLED)) {
    return {
      supported: false,
      nginxConfigured: false,
      sslProvisioned: false,
      message: "Automated Nginx/SSL provisioning is only available on the production VPS.",
    };
  }

  const availablePath = path.join(NGINX_SITES_AVAILABLE, domain);
  const enabledPath = path.join(NGINX_SITES_ENABLED, domain);
  const certPath = path.join(LETSENCRYPT_LIVE, domain, "fullchain.pem");

  let createdNewConfig = false;
  let nginxConfigured = false;

  try {
    // Only write initial HTTP config if config doesn't already exist
    // (preserves existing Certbot-managed SSL blocks!)
    if (!existsSync(availablePath)) {
      await fs.writeFile(availablePath, buildHttpNginxConfig(domain), "utf8");
      createdNewConfig = true;
    }

    if (!existsSync(enabledPath)) {
      await fs.symlink(availablePath, enabledPath);
      createdNewConfig = true;
    }

    // Validate Nginx configuration BEFORE reloading
    await execFileAsync("/usr/sbin/nginx", ["-t"], { timeout: 15000 });
    await execFileAsync("/bin/systemctl", ["reload", "nginx"], { timeout: 15000 });
    nginxConfigured = true;
  } catch (err: any) {
    // Roll back ONLY if we created the config in this run so the site stays healthy
    if (createdNewConfig) {
      await fs.unlink(enabledPath).catch(() => undefined);
      await fs.unlink(availablePath).catch(() => undefined);
    }
    console.error(`[Nginx Provision] Failed for ${domain}:`, err?.stderr || err?.message || err);
    return {
      supported: true,
      nginxConfigured: false,
      sslProvisioned: false,
      message: "Nginx configuration test failed and was safely rolled back.",
      error: err?.stderr || err?.message || "Nginx configuration failed.",
    };
  }

  // If a Let's Encrypt certificate already exists, we're done!
  if (existsSync(certPath)) {
    return {
      supported: true,
      nginxConfigured: true,
      sslProvisioned: true,
      message: `Nginx is configured and HTTPS SSL certificate is active for "${domain}".`,
    };
  }

  // Run Certbot to obtain SSL certificate automatically
  const certbotBin = existsSync("/usr/bin/certbot") ? "/usr/bin/certbot" : "certbot";
  try {
    await execFileAsync(
      certbotBin,
      [
        "--nginx",
        "-d",
        domain,
        "-d",
        `www.${domain}`,
        "--non-interactive",
        "--agree-tos",
        "--register-unsafely-without-email",
        "--redirect",
      ],
      { timeout: 90000 }
    );
    return {
      supported: true,
      nginxConfigured: true,
      sslProvisioned: true,
      message: `Nginx configured and Let's Encrypt SSL certificate issued for "${domain}" and "www.${domain}".`,
    };
  } catch (bothErr: any) {
    // Retry root domain only in case www.<domain> isn't pointed yet
    try {
      await execFileAsync(
        certbotBin,
        [
          "--nginx",
          "-d",
          domain,
          "--non-interactive",
          "--agree-tos",
          "--register-unsafely-without-email",
          "--redirect",
        ],
        { timeout: 90000 }
      );
      return {
        supported: true,
        nginxConfigured: true,
        sslProvisioned: true,
        message: `Nginx configured and SSL certificate issued for "${domain}". (Add an A record for www.${domain} to also cover www.)`,
      };
    } catch (rootErr: any) {
      const detail = String(rootErr?.stderr || rootErr?.message || bothErr?.message || "").slice(0, 260);
      console.warn(`[Certbot] Failed for ${domain}:`, detail);
      return {
        supported: true,
        nginxConfigured: true,
        sslProvisioned: false,
        message:
          "Nginx was configured, but Certbot could not issue the SSL certificate yet. If using Cloudflare, temporarily set DNS proxy to 'DNS only' (gray cloud), wait 2 minutes, and click Verify again.",
        error: detail,
      };
    }
  }
}
