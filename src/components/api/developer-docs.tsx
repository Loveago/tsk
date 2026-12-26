"use client";

import * as React from "react";
import { Download, Copy, Check, Terminal, Code2, Globe, Shield, Zap, AlertCircle, Play, FileDown, ExternalLink, Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ScrollableTabs } from "@/components/ui/scrollable-tabs";
import { useToast } from "@/components/toast";

export function DeveloperDocs({
  onOpenPlayground,
}: {
  onOpenPlayground?: (endpointId: string) => void;
} = {}) {
  const { toast } = useToast();
  const [copiedId, setCopiedId] = React.useState<string | null>(null);
  const [langTab, setLangTab] = React.useState<"curl" | "javascript" | "nodejs" | "python" | "php">("curl");
  const [batchLangTab, setBatchLangTab] = React.useState<"curl" | "javascript" | "nodejs" | "python" | "php">("curl");
  const [verifyLangTab, setVerifyLangTab] = React.useState<"curl" | "javascript" | "python">("curl");
  const [notReceivedLangTab, setNotReceivedLangTab] = React.useState<"curl" | "javascript" | "nodejs" | "python" | "php">("curl");
  const [origin, setOrigin] = React.useState<string>(() => {
    if (typeof window !== "undefined") {
      return window.location.origin;
    }
    return "";
  });

  React.useEffect(() => {
    if (typeof window !== "undefined" && !origin) {
      setOrigin(window.location.origin);
    }
  }, [origin]);

  const copy = (id: string, text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    toast("Copied to clipboard", "success");
    setTimeout(() => setCopiedId(null), 2000);
  };

  const effectiveOrigin = origin || (typeof window !== "undefined" ? window.location.origin : "");
  const apiBaseUrl = effectiveOrigin ? `${effectiveOrigin}/v1` : "/v1";
  const ordersEndpoint = effectiveOrigin ? `${effectiveOrigin}/v1/orders` : "/v1/orders";
  const verifyEndpoint = effectiveOrigin ? `${effectiveOrigin}/v1/numbers/verify` : "/v1/numbers/verify";

  const curlVerifyExample = `curl -X POST "${verifyEndpoint}" \\
  -H "Authorization: Bearer ck_live_xxxxxxxxxxxxxxxxxxxxxxxx" \\
  -H "Content-Type: application/json" \\
  -d '{
    "numbers": ["0241234567", "0201234567", "0549999999"]
  }'`;

  const jsVerifyExample = `const response = await fetch("${verifyEndpoint}", {
  method: "POST",
  headers: {
    "Authorization": "Bearer ck_live_xxxxxxxxxxxxxxxxxxxxxxxx",
    "Content-Type": "application/json"
  },
  body: JSON.stringify({
    numbers: ["0241234567", "0201234567", "0549999999"]
  })
});

const data = await response.json();
console.log(data);`;

  const pythonVerifyExample = `import requests

url = "${verifyEndpoint}"
headers = {
    "Authorization": "Bearer ck_live_xxxxxxxxxxxxxxxxxxxxxxxx",
    "Content-Type": "application/json"
}
payload = {
    "numbers": ["0241234567", "0201234567", "0549999999"]
}

response = requests.post(url, json=payload, headers=headers)
print(response.json())`;

  const curlOrderExample = `curl -X POST "${ordersEndpoint}" \\
  -H "Authorization: Bearer ck_live_xxxxxxxxxxxxxxxxxxxxxxxx" \\
  -H "Idempotency-Key: SHOP-ORD-10001" \\
  -H "Content-Type: application/json" \\
  -d '{
    "network": "MTN",
    "packageId": "mtn-1gb",
    "recipient": "0241234567",
    "reference": "SHOP-ORD-10001"
  }'`;

  const jsOrderExample = `const response = await fetch("${ordersEndpoint}", {
  method: "POST",
  headers: {
    "Authorization": "Bearer ck_live_xxxxxxxxxxxxxxxxxxxxxxxx",
    "Idempotency-Key": "SHOP-ORD-10001",
    "Content-Type": "application/json"
  },
  body: JSON.stringify({
    network: "MTN",
    packageId: "mtn-1gb",
    recipient: "0241234567",
    reference: "SHOP-ORD-10001"
  })
});

const data = await response.json();
console.log(data);`;

  const nodeOrderExample = `const axios = require("axios");

async function placeOrder() {
  const { data } = await axios.post(
    "${ordersEndpoint}",
    {
      network: "MTN",
      packageId: "mtn-1gb",
      recipient: "0241234567",
      reference: "SHOP-ORD-10001"
    },
    {
      headers: {
        Authorization: "Bearer ck_live_xxxxxxxxxxxxxxxxxxxxxxxx",
        "Idempotency-Key": "SHOP-ORD-10001",
        "Content-Type": "application/json"
      }
    }
  );
  console.log("Order created:", data);
}

placeOrder();`;

  const pythonOrderExample = `import requests

url = "${ordersEndpoint}"
headers = {
    "Authorization": "Bearer ck_live_xxxxxxxxxxxxxxxxxxxxxxxx",
    "Idempotency-Key": "SHOP-ORD-10001",
    "Content-Type": "application/json"
}
payload = {
    "network": "MTN",
    "packageId": "mtn-1gb",
    "recipient": "0241234567",
    "reference": "SHOP-ORD-10001"
}

response = requests.post(url, json=payload, headers=headers)
print(response.json())`;

  const phpOrderExample = `<?php
$ch = curl_init("${ordersEndpoint}");
$payload = json_encode([
    "network" => "MTN",
    "packageId" => "mtn-1gb",
    "recipient" => "0241234567",
    "reference" => "SHOP-ORD-10001"
]);

curl_setopt_array($ch, [
    CURLOPT_POST => true,
    CURLOPT_POSTFIELDS => $payload,
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_HTTPHEADER => [
        "Authorization: Bearer ck_live_xxxxxxxxxxxxxxxxxxxxxxxx",
        "Idempotency-Key: SHOP-ORD-10001",
        "Content-Type: application/json"
    ]
]);

$response = curl_exec($ch);
curl_close($ch);
echo $response;`;

  const curlBatchExample = `curl -X POST "${ordersEndpoint}" \\
  -H "Authorization: Bearer ck_live_xxxxxxxxxxxxxxxxxxxxxxxx" \\
  -H "Idempotency-Key: invoice-20260903-batch-001" \\
  -H "Content-Type: application/json" \\
  -d '{
    "externalReference": "invoice-20260903-batch-001",
    "network": "MTN",
    "entries": [
      { "number": "0541234567", "allocationGB": 5 },
      { "number": "0541234568", "allocationGB": 10 },
      { "number": "0241234569", "allocationGB": 2 }
    ]
  }'`;

  const jsBatchExample = `const response = await fetch("${ordersEndpoint}", {
  method: "POST",
  headers: {
    "Authorization": "Bearer ck_live_xxxxxxxxxxxxxxxxxxxxxxxx",
    "Idempotency-Key": "invoice-20260903-batch-001",
    "Content-Type": "application/json"
  },
  body: JSON.stringify({
    externalReference: "invoice-20260903-batch-001",
    network: "MTN",
    entries: [
      { number: "0541234567", allocationGB: 5 },
      { number: "0541234568", allocationGB: 10 },
      { number: "0241234569", allocationGB: 2 }
    ]
  })
});

const data = await response.json();
console.log(data);`;

  const nodeBatchExample = `const axios = require("axios");

async function placeBatchOrder() {
  const { data } = await axios.post(
    "${ordersEndpoint}",
    {
      externalReference: "invoice-20260903-batch-001",
      network: "MTN",
      entries: [
        { number: "0541234567", allocationGB: 5 },
        { number: "0541234568", allocationGB: 10 },
        { number: "0241234569", allocationGB: 2 }
      ]
    },
    {
      headers: {
        Authorization: "Bearer ck_live_xxxxxxxxxxxxxxxxxxxxxxxx",
        "Idempotency-Key": "invoice-20260903-batch-001",
        "Content-Type": "application/json"
      }
    }
  );
  console.log("Batch order created:", data);
}

placeBatchOrder();`;

  const pythonBatchExample = `import requests

url = "${ordersEndpoint}"
headers = {
    "Authorization": "Bearer ck_live_xxxxxxxxxxxxxxxxxxxxxxxx",
    "Idempotency-Key": "invoice-20260903-batch-001",
    "Content-Type": "application/json"
}
payload = {
    "externalReference": "invoice-20260903-batch-001",
    "network": "MTN",
    "entries": [
        {"number": "0541234567", "allocationGB": 5},
        {"number": "0541234568", "allocationGB": 10},
        {"number": "0241234569", "allocationGB": 2}
    ]
}

response = requests.post(url, json=payload, headers=headers)
print(response.json())`;

  const phpBatchExample = `<?php
$ch = curl_init("${ordersEndpoint}");
$payload = json_encode([
    "externalReference" => "invoice-20260903-batch-001",
    "network" => "MTN",
    "entries" => [
        ["number" => "0541234567", "allocationGB" => 5],
        ["number" => "0541234568", "allocationGB" => 10],
        ["number" => "0241234569", "allocationGB" => 2]
    ]
]);

curl_setopt_array($ch, [
    CURLOPT_POST => true,
    CURLOPT_POSTFIELDS => $payload,
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_HTTPHEADER => [
        "Authorization: Bearer ck_live_xxxxxxxxxxxxxxxxxxxxxxxx",
        "Idempotency-Key: invoice-20260903-batch-001",
        "Content-Type: application/json"
    ]
]);

$response = curl_exec($ch);
curl_close($ch);
echo $response;`;

  const notReceivedUrl = effectiveOrigin ? `${effectiveOrigin}/v1/orders/API-839201/not-received` : "/v1/orders/API-839201/not-received";

  const curlNotReceivedExample = `curl -X POST "${notReceivedUrl}" \\
  -H "Authorization: Bearer ck_live_xxxxxxxxxxxxxxxxxxxxxxxx" \\
  -H "Content-Type: application/json" \\
  -d '{
    "reason": "Customer reported no data bundle received after 2 hours"
  }'`;

  const jsNotReceivedExample = `const response = await fetch("${notReceivedUrl}", {
  method: "POST",
  headers: {
    "Authorization": "Bearer ck_live_xxxxxxxxxxxxxxxxxxxxxxxx",
    "Content-Type": "application/json"
  },
  body: JSON.stringify({
    reason: "Customer reported no data bundle received after 2 hours"
    // For batch orders or multi-entry reports:
    // orderEntryId: 91234,
    // number: "0541234567"
  })
});

const data = await response.json();
console.log(data);`;

  const nodeNotReceivedExample = `const axios = require("axios");

async function reportNotReceived() {
  const { data } = await axios.post(
    "${notReceivedUrl}",
    {
      reason: "Customer reported no data bundle received after 2 hours"
      // orderEntryId: 91234,
      // number: "0541234567"
    },
    {
      headers: {
        Authorization: "Bearer ck_live_xxxxxxxxxxxxxxxxxxxxxxxx",
        "Content-Type": "application/json"
      }
    }
  );
  console.log(data);
}

reportNotReceived();`;

  const pythonNotReceivedExample = `import requests

url = "${notReceivedUrl}"
headers = {
    "Authorization": "Bearer ck_live_xxxxxxxxxxxxxxxxxxxxxxxx",
    "Content-Type": "application/json"
}
payload = {
    "reason": "Customer reported no data bundle received after 2 hours"
    # "orderEntryId": 91234,
    # "number": "0541234567"
}

response = requests.post(url, json=payload, headers=headers)
print(response.status_code)
print(response.json())`;

  const phpNotReceivedExample = `<?php
$orderId = "API-839201";
$url = "${notReceivedUrl}";
$apiKey = "ck_live_xxxxxxxxxxxxxxxxxxxxxxxx";

$payload = json_encode([
  "reason" => "Customer reported no data bundle received after 2 hours"
]);

$ch = curl_init($url);
curl_setopt_array($ch, [
  CURLOPT_RETURNTRANSFER => true,
  CURLOPT_POST => true,
  CURLOPT_HTTPHEADER => [
    "Authorization: Bearer " . $apiKey,
    "Content-Type: application/json"
  ],
  CURLOPT_POSTFIELDS => $payload
]);

$response = curl_exec($ch);
curl_close($ch);
echo $response;`;

  const webhookVerifyNode = `import crypto from "crypto";

function verifyTskconnectWebhook(rawBody, signatureHeader, timestampHeader, secret) {
  const payloadToSign = \`\${timestampHeader}.\${rawBody}\`;
  const expectedSignature = crypto
    .createHmac("sha256", secret)
    .update(payloadToSign)
    .digest("hex");
  
  const cleanHeader = signatureHeader.replace(/^sha256=/, "");
  return crypto.timingSafeEqual(
    Buffer.from(expectedSignature),
    Buffer.from(cleanHeader)
  );
}`;

  return (
    <div className="space-y-8 text-slate-800 dark:text-slate-100">
      {/* Intro Header */}
      <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-xl font-bold tracking-tight">Tskconnect Developer API Reference</h2>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              Complete reference for integrating automated mobile data fulfillment into your apps.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <a
              href="/api/developer/docs/pdf"
              download="Tskconnect-API-Documentation.pdf"
            >
              <Button size="sm" className="gap-2 bg-blue-600 hover:bg-blue-700 text-white font-medium shadow-sm">
                <FileDown className="h-4 w-4" /> Export to PDF
              </Button>
            </a>
            <a
              href="/api/developer/docs/pdf?view=true"
              target="_blank"
              rel="noopener noreferrer"
            >
              <Button variant="outline" size="sm" className="gap-2" title="Preview PDF in a new tab">
                <ExternalLink className="h-4 w-4" /> View PDF
              </Button>
            </a>
            <a href="/v1/openapi.json" target="_blank" download="openapi.json">
              <Button variant="outline" size="sm" className="gap-2" title="Machine-readable OpenAPI 3.1 specification">
                <Download className="h-4 w-4" /> OpenAPI Spec (JSON)
              </Button>
            </a>
          </div>
        </div>

        <div className="mt-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 rounded-xl border border-blue-100 bg-blue-50/60 p-3.5 text-xs text-blue-900 dark:border-blue-900/40 dark:bg-blue-950/20 dark:text-blue-200">
          <div className="flex items-center gap-2.5">
            <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-blue-600 text-white font-bold text-[10px]">i</span>
            <p>
              <strong>Handing off to external developers?</strong> Use the <strong>Export to PDF</strong> button to download the official 7-page technical guide with all endpoint signatures, idempotency rules, webhook security snippets, and error tables.
            </p>
          </div>
          <a href="/api/developer/docs/pdf" download="Tskconnect-API-Documentation.pdf" className="shrink-0 self-end sm:self-center">
            <Button size="sm" variant="outline" className="h-7 text-xs gap-1.5 border-blue-300 dark:border-blue-700 hover:bg-blue-100 dark:hover:bg-blue-900/50">
              <FileDown className="h-3.5 w-3.5" /> Download PDF
            </Button>
          </a>
        </div>

        <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div className="rounded-xl bg-slate-50 p-4 dark:bg-slate-800/60">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">Base URL</p>
              <button
                type="button"
                onClick={() => copy("base-url", apiBaseUrl)}
                className="text-[10px] font-semibold text-blue-600 hover:underline dark:text-blue-400"
              >
                {copiedId === "base-url" ? "Copied" : "Copy"}
              </button>
            </div>
            <p className="mt-1 font-mono text-xs font-semibold text-blue-600 dark:text-blue-400 break-all select-all">
              {apiBaseUrl}
            </p>
          </div>

          <div className="rounded-xl bg-slate-50 p-4 dark:bg-slate-800/60">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">Auth Header</p>
            <p className="mt-1 font-mono text-xs font-semibold">
              Authorization: Bearer ck_live_...
            </p>
          </div>
          <div className="rounded-xl bg-slate-50 p-4 dark:bg-slate-800/60">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">Response Format</p>
            <p className="mt-1 font-mono text-sm font-semibold">application/json</p>
          </div>
        </div>
      </div>

      {/* Authentication & Idempotency */}
      <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
        <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center gap-2.5">
            <div className="rounded-lg bg-blue-500/10 p-2 text-blue-600 dark:text-blue-400">
              <Shield className="h-5 w-5" />
            </div>
            <h3 className="text-base font-bold">Authentication</h3>
          </div>
          <p className="mt-3 text-sm text-slate-600 dark:text-slate-300">
            Authenticate all requests by passing your API key as a Bearer token in the{" "}
            <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-xs dark:bg-slate-800">Authorization</code>{" "}
            header:
          </p>
          <pre className="mt-3 overflow-x-auto rounded-xl bg-slate-950 p-3.5 font-mono text-xs text-slate-200">
            Authorization: Bearer ck_live_xxxxxxxxxxxxxxxxxxxx
          </pre>
          <p className="mt-3 text-xs text-slate-500">
            Production keys (<code className="font-mono">ck_live_...</code>) deduct from your live wallet balance and dispatch live orders.
            Test keys (<code className="font-mono">ck_test_...</code>) operate in sandbox mode.
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center gap-2.5">
            <div className="rounded-lg bg-emerald-500/10 p-2 text-emerald-600 dark:text-emerald-400">
              <Zap className="h-5 w-5" />
            </div>
            <h3 className="text-base font-bold">Idempotency-Key</h3>
          </div>
          <p className="mt-3 text-sm text-slate-600 dark:text-slate-300">
            To prevent duplicate orders when network timeouts or retries occur, provide an{" "}
            <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-xs dark:bg-slate-800">Idempotency-Key</code>{" "}
            header on order creation:
          </p>
          <pre className="mt-3 overflow-x-auto rounded-xl bg-slate-950 p-3.5 font-mono text-xs text-slate-200">
            Idempotency-Key: SHOP-ORD-10001
          </pre>
          <p className="mt-3 text-xs text-slate-500">
            If the same key is submitted again, the server returns the existing order safely without double-charging your account.
          </p>
        </div>
      </div>

      {/* Code Examples */}
      <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b border-slate-100 pb-4 dark:border-slate-800">
          <div>
            <h3 className="text-base font-bold">Quickstart: Create Order</h3>
            <p className="text-xs text-slate-500">POST /v1/orders</p>
          </div>
          <div className="w-full sm:w-auto sm:max-w-md">
            <ScrollableTabs
              tabs={[
                { key: "curl", label: "cURL" },
                { key: "javascript", label: "JavaScript" },
                { key: "nodejs", label: "Node.js" },
                { key: "python", label: "Python" },
                { key: "php", label: "PHP" },
              ]}
              activeTab={langTab}
              onChange={(k) => setLangTab(k as any)}
            />
          </div>
        </div>

        <div className="relative mt-4">
          <pre className="overflow-x-auto rounded-xl bg-slate-950 p-4 font-mono text-xs text-slate-200">
            {langTab === "curl" && curlOrderExample}
            {langTab === "javascript" && jsOrderExample}
            {langTab === "nodejs" && nodeOrderExample}
            {langTab === "python" && pythonOrderExample}
            {langTab === "php" && phpOrderExample}
          </pre>
          <button
            onClick={() =>
              copy(
                "code-quickstart",
                langTab === "curl"
                  ? curlOrderExample
                  : langTab === "javascript"
                  ? jsOrderExample
                  : langTab === "nodejs"
                  ? nodeOrderExample
                  : langTab === "python"
                  ? pythonOrderExample
                  : phpOrderExample
              )
            }
            className="absolute right-3 top-3 rounded-lg bg-white/10 p-2 text-slate-300 hover:bg-white/20"
            title="Copy code"
          >
            {copiedId === "code-quickstart" ? <Check className="h-4 w-4 text-emerald-400" /> : <Copy className="h-4 w-4" />}
          </button>
        </div>

        <div className="mt-4">
          <p className="text-xs font-semibold text-slate-500">Example JSON Response (HTTP 201 Created):</p>
          <pre className="mt-2 overflow-x-auto rounded-xl bg-slate-950 p-4 font-mono text-xs text-slate-200">
{`{
  "success": true,
  "data": {
    "orderId": "API-839201",
    "reference": "SHOP-ORD-10001",
    "network": "MTN",
    "package": "1GB",
    "recipient": "0241234567",
    "amount": 3.80,
    "status": "PENDING",
    "createdAt": "2026-09-12T13:45:00.000Z"
  },
  "requestId": "req_839201"
}`}
          </pre>
        </div>
      </div>

      {/* Batch Orders (Multiple Recipients) */}
      <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b border-slate-100 pb-4 dark:border-slate-800">
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-base font-bold">Batch Orders (Multiple Recipients)</h3>

            </div>
            <p className="text-xs text-slate-500">POST /v1/orders or POST /v1/orders/batch</p>
          </div>
          <div className="w-full sm:w-auto sm:max-w-md">
            <ScrollableTabs
              tabs={[
                { key: "curl", label: "cURL" },
                { key: "javascript", label: "JavaScript" },
                { key: "nodejs", label: "Node.js" },
                { key: "python", label: "Python" },
                { key: "php", label: "PHP" },
              ]}
              activeTab={batchLangTab}
              onChange={(k) => setBatchLangTab(k as any)}
            />
          </div>
        </div>

        <div className="mt-4 rounded-xl border border-blue-100 bg-blue-50/50 p-4 text-xs text-blue-900 dark:border-blue-900/40 dark:bg-blue-950/20 dark:text-blue-200">
          <p className="font-semibold">💡 Automatic Blocked & Duplicate Number Filtering</p>
          <p className="mt-1">
            When submitting batch orders, phone numbers blocked by providers or invalid formats are automatically separated into <code className="rounded bg-blue-100/70 px-1 py-0.5 font-mono dark:bg-blue-900/50">filteredOutEntries</code> with descriptive reasons. As long as at least one valid recipient remains, the batch succeeds with HTTP 201 Created and you are only charged for valid entries.
          </p>
        </div>

        <div className="relative mt-4">
          <pre className="overflow-x-auto rounded-xl bg-slate-950 p-4 font-mono text-xs text-slate-200">
            {batchLangTab === "curl" && curlBatchExample}
            {batchLangTab === "javascript" && jsBatchExample}
            {batchLangTab === "nodejs" && nodeBatchExample}
            {batchLangTab === "python" && pythonBatchExample}
            {batchLangTab === "php" && phpBatchExample}
          </pre>
          <button
            onClick={() =>
              copy(
                "code-batch",
                batchLangTab === "curl"
                  ? curlBatchExample
                  : batchLangTab === "javascript"
                  ? jsBatchExample
                  : batchLangTab === "nodejs"
                  ? nodeBatchExample
                  : batchLangTab === "python"
                  ? pythonBatchExample
                  : phpBatchExample
              )
            }
            className="absolute right-3 top-3 rounded-lg bg-white/10 p-2 text-slate-300 hover:bg-white/20"
            title="Copy code"
          >
            {copiedId === "code-batch" ? <Check className="h-4 w-4 text-emerald-400" /> : <Copy className="h-4 w-4" />}
          </button>
        </div>

        <div className="mt-4">
          <p className="text-xs font-semibold text-slate-500">Example Batch Response (HTTP 201 Created):</p>
          <pre className="mt-2 overflow-x-auto rounded-xl bg-slate-950 p-4 font-mono text-xs text-slate-200">
{`{
  "success": true,
  "data": {
    "orderId": "API-CF-BATCH-000185",
    "batchCode": "CF-BATCH-000185",
    "externalReference": "invoice-20260903-batch-001",
    "status": "pending",
    "cost": 55.00,
    "estimatedCost": 55.00,
    "totalCount": 2,
    "processedCount": 0,
    "reused": false,
    "message": "Order submitted successfully",
    "entries": [
      {
        "id": 101,
        "number": "0541234567",
        "allocationGB": 5,
        "status": "pending"
      },
      {
        "id": 102,
        "number": "0541234568",
        "allocationGB": 10,
        "status": "pending"
      }
    ],
    "filteredOutEntries": [
      {
        "number": "0240000000",
        "allocationGB": 2,
        "reason": "Number is blocked by provider",
        "type": "blocked"
      }
    ],
    "order": {
      "orderId": "API-CF-BATCH-000185",
      "externalReference": "invoice-20260903-batch-001",
      "status": "pending",
      "totalCount": 2,
      "processedCount": 0,
      "createdAt": "2026-09-23T20:30:00.000Z",
      "updatedAt": "2026-09-23T20:30:00.000Z",
      "entries": [...]
    }
  },
  "requestId": "req_batch_839201"
}`}
          </pre>
        </div>
      </div>

      {/* Endpoints Table */}
      <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <h3 className="text-base font-bold">API Endpoints Summary</h3>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-100 text-slate-400 dark:border-slate-800">
                <th className="pb-3 font-semibold">Method</th>
                <th className="pb-3 font-semibold">Endpoint</th>
                <th className="pb-3 font-semibold">Scope Required</th>
                <th className="pb-3 font-semibold">Description</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-mono dark:divide-slate-800">
              <tr>
                <td className="py-2.5 font-bold text-emerald-600">GET</td>
                <td className="py-2.5 font-semibold text-slate-800 dark:text-slate-200">/v1/networks</td>
                <td className="py-2.5 text-slate-500">networks:read</td>
                <td className="py-2.5 font-sans text-slate-600 dark:text-slate-400">List available mobile data networks</td>
              </tr>
              <tr>
                <td className="py-2.5 font-bold text-emerald-600">GET</td>
                <td className="py-2.5 font-semibold text-slate-800 dark:text-slate-200">/v1/networks/status</td>
                <td className="py-2.5 text-slate-500">networks:read</td>
                <td className="py-2.5 font-sans text-slate-600 dark:text-slate-400">Check operational & order availability status</td>
              </tr>
              <tr>
                <td className="py-2.5 font-bold text-emerald-600">GET</td>
                <td className="py-2.5 font-semibold text-slate-800 dark:text-slate-200">/v1/packages</td>
                <td className="py-2.5 text-slate-500">packages:read</td>
                <td className="py-2.5 font-sans text-slate-600 dark:text-slate-400">Get data bundles and tier pricing (?network=mtn)</td>
              </tr>
              <tr>
                <td className="py-2.5 font-bold text-blue-600">POST</td>
                <td className="py-2.5 font-semibold text-slate-800 dark:text-slate-200">/v1/orders</td>
                <td className="py-2.5 text-slate-500">orders:create</td>
                <td className="py-2.5 font-sans text-slate-600 dark:text-slate-400">Create order (single or batch with entries array)</td>
              </tr>
              <tr>
                <td className="py-2.5 font-bold text-blue-600">POST</td>
                <td className="py-2.5 font-semibold text-slate-800 dark:text-slate-200">
                  <span>/v1/orders/batch</span>
                </td>
                <td className="py-2.5 text-slate-500">orders:create</td>
                <td className="py-2.5 font-sans text-slate-600 dark:text-slate-400">Submit multi-recipient batch order with auto blocked number filter</td>
              </tr>
              <tr>
                <td className="py-2.5 font-bold text-emerald-600">GET</td>
                <td className="py-2.5 font-semibold text-slate-800 dark:text-slate-200">/v1/orders/:id</td>
                <td className="py-2.5 text-slate-500">orders:read</td>
                <td className="py-2.5 font-sans text-slate-600 dark:text-slate-400">Get order or batch details by orderId or batchCode</td>
              </tr>
              <tr>
                <td className="py-2.5 font-bold text-emerald-600">GET</td>
                <td className="py-2.5 font-semibold text-slate-800 dark:text-slate-200">/v1/orders/reference/:ref</td>
                <td className="py-2.5 text-slate-500">orders:read</td>
                <td className="py-2.5 font-sans text-slate-600 dark:text-slate-400">Check order or batch status by your external reference</td>
              </tr>
              <tr>
                <td className="py-2.5 font-bold text-blue-600">POST</td>
                <td className="py-2.5 font-semibold text-slate-800 dark:text-slate-200">/v1/orders/status</td>
                <td className="py-2.5 text-slate-500">orders:status</td>
                <td className="py-2.5 font-sans text-slate-600 dark:text-slate-400">Bulk check up to 100 orders in one request</td>
              </tr>
              <tr>
                <td className="py-2.5 font-bold text-emerald-600">GET</td>
                <td className="py-2.5 font-semibold text-slate-800 dark:text-slate-200">/v1/orders</td>
                <td className="py-2.5 text-slate-500">orders:read</td>
                <td className="py-2.5 font-sans text-slate-600 dark:text-slate-400">Paginated order history with search and filters</td>
              </tr>
              <tr>
                <td className="py-2.5 font-bold text-emerald-600">GET</td>
                <td className="py-2.5 font-semibold text-slate-800 dark:text-slate-200">/v1/balance</td>
                <td className="py-2.5 text-slate-500">balance:read</td>
                <td className="py-2.5 font-sans text-slate-600 dark:text-slate-400">Check current wallet balance in GHS</td>
              </tr>
              <tr>
                <td className="py-2.5 font-bold text-emerald-600">GET</td>
                <td className="py-2.5 font-semibold text-slate-800 dark:text-slate-200">/v1/webhooks</td>
                <td className="py-2.5 text-slate-500">webhooks:read</td>
                <td className="py-2.5 font-sans text-slate-600 dark:text-slate-400">Get webhook configuration & delivery history</td>
              </tr>
              <tr>
                <td className="py-2.5 font-bold text-blue-600">POST</td>
                <td className="py-2.5 font-semibold text-slate-800 dark:text-slate-200">/v1/webhooks</td>
                <td className="py-2.5 text-slate-500">webhooks:manage</td>
                <td className="py-2.5 font-sans text-slate-600 dark:text-slate-400">Create or update webhook endpoint (supports multiple webhooks &amp; API key scoping)</td>
              </tr>
              <tr>
                <td className="py-2.5 font-bold text-red-600">DELETE</td>
                <td className="py-2.5 font-semibold text-slate-800 dark:text-slate-200">/v1/webhooks?id=...</td>
                <td className="py-2.5 text-slate-500">webhooks:manage</td>
                <td className="py-2.5 font-sans text-slate-600 dark:text-slate-400">Delete a specific webhook endpoint</td>
              </tr>
              <tr>
                <td className="py-2.5 font-bold text-blue-600">POST</td>
                <td className="py-2.5 font-semibold text-slate-800 dark:text-slate-200">/v1/webhooks/test</td>
                <td className="py-2.5 text-slate-500">webhooks:manage</td>
                <td className="py-2.5 font-sans text-slate-600 dark:text-slate-400">Trigger test webhook ping to verify listener</td>
              </tr>
              <tr>
                <td className="py-2.5 font-bold text-blue-600">POST / GET</td>
                <td className="py-2.5 font-semibold text-slate-800 dark:text-slate-200">
                  <div className="flex items-center gap-2">
                    <span>/v1/numbers/verify</span>
                    {onOpenPlayground && (
                      <button
                        type="button"
                        onClick={() => onOpenPlayground("post-verify-numbers")}
                        className="rounded bg-blue-50 px-1.5 py-0.5 text-[10px] font-semibold text-blue-600 transition hover:bg-blue-100 dark:bg-blue-950/40 dark:text-blue-400 dark:hover:bg-blue-900/60"
                      >
                        Playground ↗
                      </button>
                    )}
                  </div>
                </td>
                <td className="py-2.5 text-slate-500">numbers:verify</td>
                <td className="py-2.5 font-sans text-slate-600 dark:text-slate-400">Pre-check if phone numbers are verified before ordering (batch up to 100)</td>
              </tr>
              <tr>
                <td className="py-2.5 font-bold text-emerald-600">GET</td>
                <td className="py-2.5 font-semibold text-slate-800 dark:text-slate-200">/v1/status</td>
                <td className="py-2.5 text-slate-500">None (Public)</td>
                <td className="py-2.5 font-sans text-slate-600 dark:text-slate-400">Operational status of all system components</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      {/* Pre-Order Number Verification */}
      <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b border-slate-100 pb-4 dark:border-slate-800">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded bg-blue-500/10 px-2 py-0.5 font-mono text-xs font-bold text-blue-600 dark:text-blue-400">
                POST / GET
              </span>
              <h3 className="text-base font-bold">Number Verification</h3>
              {onOpenPlayground && (
                <button
                  type="button"
                  onClick={() => onOpenPlayground("post-verify-numbers")}
                  className="flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2 py-0.5 text-xs font-semibold text-blue-700 transition hover:bg-blue-100 dark:border-blue-900/50 dark:bg-blue-950/50 dark:text-blue-300 dark:hover:bg-blue-900/60"
                >
                  <Play className="h-3 w-3 fill-current" />
                  Try in Playground
                </button>
              )}
            </div>
            <p className="mt-1 text-xs text-slate-500">
              /v1/numbers/verify • Required Scope: <code className="font-mono text-slate-700 dark:text-slate-300">numbers:verify</code>
            </p>
          </div>
          <div className="w-full sm:w-auto sm:max-w-xs">
            <ScrollableTabs
              tabs={[
                { key: "curl", label: "cURL" },
                { key: "javascript", label: "JavaScript" },
                { key: "python", label: "Python" },
              ]}
              activeTab={verifyLangTab}
              onChange={(k) => setVerifyLangTab(k as any)}
            />
          </div>
        </div>

        <p className="mt-4 text-sm text-slate-600 dark:text-slate-300">
          Pre-check Ghanaian phone numbers against our verified database <strong>before placing an order</strong> to prevent rejected transactions:
        </p>

        <ul className="mt-2 space-y-1.5 text-xs text-slate-500 dark:text-slate-400 list-disc list-inside">
          <li><strong>MTN:</strong> Verified against the active database. When number verification is enforced, unverified MTN numbers cannot be ordered.</li>
          <li><strong>Telecel, AT iShare &amp; AT Big Time:</strong> Pre-verification is not required. Valid numbers automatically return <code className="font-mono">verified: true</code> and <code className="font-mono">canOrder: true</code>. Supported network values: <code className="font-mono">MTN</code>, <code className="font-mono">TELECEL</code>, <code className="font-mono">AIRTELTIGO</code>, and <code className="font-mono">AIRTELTIGO_BIGTIME</code> (aliases <code className="font-mono">AT_BIGTIME</code> / <code className="font-mono">AT Big Time</code> accepted).</li>
          <li><strong>Sandbox Mode:</strong> When using test keys (<code className="font-mono">ck_test_...</code>), all valid numbers return <code className="font-mono">verified: true</code>.</li>
          <li><strong>Batch Verification:</strong> Check up to 100 phone numbers in a single POST request (array or single string), or query via GET <code className="font-mono">?number=...</code> or <code className="font-mono">?numbers=...</code>.</li>
        </ul>

        <div className="relative mt-4">
          <pre className="overflow-x-auto rounded-xl bg-slate-950 p-4 font-mono text-xs text-slate-200">
            {verifyLangTab === "curl" && curlVerifyExample}
            {verifyLangTab === "javascript" && jsVerifyExample}
            {verifyLangTab === "python" && pythonVerifyExample}
          </pre>
          <button
            onClick={() =>
              copy(
                "verify-code",
                verifyLangTab === "curl"
                  ? curlVerifyExample
                  : verifyLangTab === "javascript"
                  ? jsVerifyExample
                  : pythonVerifyExample
              )
            }
            className="absolute right-3 top-3 rounded-lg bg-white/10 p-2 text-slate-300 hover:bg-white/20"
            title="Copy verification code"
          >
            {copiedId === "verify-code" ? <Check className="h-4 w-4 text-emerald-400" /> : <Copy className="h-4 w-4" />}
          </button>
        </div>

        <div className="mt-4">
          <p className="text-xs font-semibold text-slate-500">Example JSON Response (HTTP 200 OK):</p>
          <pre className="mt-2 overflow-x-auto rounded-xl bg-slate-950 p-4 font-mono text-xs text-slate-200">
{`{
  "success": true,
  "data": {
    "verified": ["0241234567", "0201234567"],
    "unverified": ["0549999999"],
    "invalid": [],
    "results": [
      {
        "number": "0241234567",
        "network": "MTN",
        "valid": true,
        "verified": true,
        "canOrder": true
      },
      {
        "number": "0201234567",
        "network": "TELECEL",
        "valid": true,
        "verified": true,
        "canOrder": true,
        "note": "TELECEL numbers do not require pre-verification"
      },
      {
        "number": "0549999999",
        "network": "MTN",
        "valid": true,
        "verified": false,
        "canOrder": false,
        "note": "This MTN number is not in our verified database. Ordering will be rejected until it is verified."
      }
    ],
    "summary": {
      "total": 3,
      "verified": 2,
      "unverified": 1,
      "invalid": 0
    }
  },
  "requestId": "req_a1b2c3d4"
}`}
          </pre>
        </div>
      </div>

      {/* Not Received Reports (Dispute Flow) */}
      <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <span className="rounded-md bg-amber-500/10 px-2 py-0.5 font-mono text-[11px] font-bold text-amber-600 dark:text-amber-400">
                POST / GET
              </span>
              <h3 className="text-base font-bold">Dispute Flow: Report Not Received</h3>
            </div>
            <p className="mt-1 text-xs text-slate-500">
              POST & GET /v1/orders/{`{id}`}/not-received (or POST /v1/orders/not-received) • Required Scope: <code className="font-mono text-slate-700 dark:text-slate-300">orders:create</code>
            </p>
          </div>
          <div className="w-full sm:w-auto sm:max-w-md">
            <ScrollableTabs
              tabs={[
                { key: "curl", label: "cURL" },
                { key: "javascript", label: "JavaScript" },
                { key: "nodejs", label: "Node.js" },
                { key: "python", label: "Python" },
                { key: "php", label: "PHP" },
              ]}
              activeTab={notReceivedLangTab}
              onChange={(k) => setNotReceivedLangTab(k as any)}
            />
          </div>
        </div>

        <p className="mt-3 text-sm text-slate-600 dark:text-slate-300">
          When an end-user reports that a data bundle was not received, submit an investigation report directly from your application or storefront. For multi-entry batch orders, specify <code className="font-mono text-xs">orderEntryId</code> or recipient <code className="font-mono text-xs">number</code>. Reports must be filed within the 24-hour reporting window.
        </p>

        <div className="relative mt-4">
          <pre className="overflow-x-auto rounded-xl bg-slate-950 p-4 font-mono text-xs text-slate-200">
            {notReceivedLangTab === "curl" && curlNotReceivedExample}
            {notReceivedLangTab === "javascript" && jsNotReceivedExample}
            {notReceivedLangTab === "nodejs" && nodeNotReceivedExample}
            {notReceivedLangTab === "python" && pythonNotReceivedExample}
            {notReceivedLangTab === "php" && phpNotReceivedExample}
          </pre>
          <button
            onClick={() =>
              copy(
                "not-received-code",
                notReceivedLangTab === "curl"
                  ? curlNotReceivedExample
                  : notReceivedLangTab === "javascript"
                  ? jsNotReceivedExample
                  : notReceivedLangTab === "nodejs"
                  ? nodeNotReceivedExample
                  : notReceivedLangTab === "python"
                  ? pythonNotReceivedExample
                  : phpNotReceivedExample
              )
            }
            className="absolute right-3 top-3 rounded-lg bg-white/10 p-2 text-slate-300 hover:bg-white/20"
            title="Copy not-received code"
          >
            {copiedId === "not-received-code" ? <Check className="h-4 w-4 text-emerald-400" /> : <Copy className="h-4 w-4" />}
          </button>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
          <div>
            <p className="text-xs font-semibold text-slate-500">1. Submit Response (HTTP 201 Created):</p>
            <pre className="mt-2 overflow-x-auto rounded-xl bg-slate-950 p-4 font-mono text-xs text-slate-200">
{`{
  "success": true,
  "data": {
    "report": {
      "reportId": "NR-00124",
      "orderId": "API-839201",
      "orderEntryId": 839201,
      "number": "0541234567",
      "allocationGb": 5,
      "status": "pending_resolution",
      "reportDate": "2026-11-03T12:00:00.000Z",
      "adminNotes": "Customer reported not received; investigation started",
      "evidenceUrl": null
    },
    "message": "Not received report submitted successfully"
  },
  "requestId": "req_nr_839201"
}`}
            </pre>
          </div>

          <div>
            <p className="text-xs font-semibold text-slate-500">2. Query Report Status (GET /v1/orders/{`{id}`}/not-received):</p>
            <pre className="mt-2 overflow-x-auto rounded-xl bg-slate-950 p-4 font-mono text-xs text-slate-200">
{`{
  "success": true,
  "data": {
    "orderId": "API-839201",
    "count": 1,
    "reports": [
      {
        "reportId": "NR-00124",
        "orderId": "API-839201",
        "status": "resolved",
        "reportDate": "2026-11-03T12:00:00.000Z",
        "resolutionDate": "2026-11-03T13:15:00.000Z",
        "adminNotes": "Verified delivered via network logs",
        "evidenceUrl": "https://api.tskconnect.com/api/evidence/12345"
      }
    ]
  },
  "requestId": "req_query_839201"
}`}
            </pre>
          </div>
        </div>

        <div className="mt-4 rounded-xl border border-amber-100 bg-amber-50/50 p-3 text-xs text-amber-900 dark:border-amber-900/40 dark:bg-amber-950/20 dark:text-amber-200">
          <span className="font-semibold">Report Status Values:</span>{" "}
          <code className="font-mono">pending_resolution</code> (awaiting provider/admin review) •{" "}
          <code className="font-mono">confirmed_sent</code> (data resent or confirmed sent) •{" "}
          <code className="font-mono">resolved</code> (resolved with delivery proof provided) •{" "}
          <code className="font-mono">refunded</code> (order refunded to balance) •{" "}
          <code className="font-mono">cancelled</code> (dispute rejected).
        </div>
      </div>

      {/* Webhook Security & Signatures */}
      <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <h3 className="text-base font-bold">Webhook Security & Signature Verification</h3>
        <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
          Every webhook delivery includes an HMAC SHA-256 signature in the{" "}
          <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-xs dark:bg-slate-800">X-Tskconnect-Signature</code>{" "}
          header and a timestamp in{" "}
          <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-xs dark:bg-slate-800">X-Tskconnect-Timestamp</code>.
          Compute the HMAC of <code className="font-mono text-xs">{`\${timestamp}.\${rawBody}`}</code> using your webhook secret to verify authenticity.
        </p>

        <div className="relative mt-4">
          <pre className="overflow-x-auto rounded-xl bg-slate-950 p-4 font-mono text-xs text-slate-200">
            {webhookVerifyNode}
          </pre>
          <button
            onClick={() => copy("webhook-verify", webhookVerifyNode)}
            className="absolute right-3 top-3 rounded-lg bg-white/10 p-2 text-slate-300 hover:bg-white/20"
            title="Copy verification code"
          >
            {copiedId === "webhook-verify" ? <Check className="h-4 w-4 text-emerald-400" /> : <Copy className="h-4 w-4" />}
          </button>
        </div>
      </div>

      {/* Webhook Events & Order Correlation */}
      <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <h3 className="text-base font-bold">Webhook Events & Order Correlation</h3>
        <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
          When automated orders transition status (e.g. accepted, processing, completed, or failed), Tskconnect dispatches real-time webhook events to your configured endpoint URL.
        </p>

        <div className="mt-4 rounded-xl border border-blue-100 bg-blue-50/50 p-4 text-xs text-blue-950 dark:border-blue-900/40 dark:bg-blue-950/20 dark:text-blue-200">
          <p className="font-semibold">🌐 Connecting Multiple Websites on a Single Account</p>
          <p className="mt-1">
            You do <strong>not</strong> need multiple Tskconnect accounts to connect multiple websites. You can add up to <strong>10 webhooks</strong> on one account using either setup:
          </p>
          <ul className="mt-2 list-disc pl-4 space-y-1">
            <li>
              <strong>Option 1 (Recommended — Separate API Key + Scoped Webhook per Website):</strong> Create one API key per website (e.g. <em>Website A</em>, <em>Website B</em>, <em>Website C</em>), then in the <strong>Webhooks</strong> tab click <strong>Add Webhook</strong> and set <strong>API Key Scope</strong> to that website&apos;s key. Orders placed with Website A&apos;s key only trigger Website A&apos;s webhook.
            </li>
            <li>
              <strong>Option 2 (One Shared API Key + Multiple Webhooks or <code className="font-mono">callbackUrl</code>):</strong> Add multiple webhooks set to <em>All API Keys (Global)</em> and filter incoming events on each site by your <code className="font-mono">reference</code> prefix (e.g. <code className="font-mono">SITEA-</code>, <code className="font-mono">SITEB-</code>), or pass a per-order <code className="font-mono">callbackUrl</code> on <code className="font-mono">POST /v1/orders</code>. Each webhook has its own <code className="font-mono">whsec_...</code> signing secret for <code className="font-mono">X-Tskconnect-Signature</code>.
            </li>
          </ul>
        </div>

        <div className="mt-4 rounded-xl border border-emerald-100 bg-emerald-50/50 p-4 text-xs text-emerald-900 dark:border-emerald-900/40 dark:bg-emerald-950/20 dark:text-emerald-200">
          <p className="font-semibold">🔗 Multi-Key Order Correlation</p>
          <p className="mt-1">
            Every webhook delivery provides stable identifiers so your listener can reliably correlate events back to your original orders:
          </p>
          <ul className="mt-2 list-disc pl-4 space-y-1">
            <li>
              <code className="rounded bg-emerald-100/70 px-1 py-0.5 font-mono dark:bg-emerald-900/50">reference</code>: Your original client or external reference (e.g. <code className="font-mono">ORD-10001</code>). Strictly preserved from creation through completion.
            </li>
            <li>
              <code className="rounded bg-emerald-100/70 px-1 py-0.5 font-mono dark:bg-emerald-900/50">batchCode</code> & <code className="rounded bg-emerald-100/70 px-1 py-0.5 font-mono dark:bg-emerald-900/50">batchOrderId</code>: For batch orders, preserves the batch code (<code className="font-mono">CF-BATCH-001696</code>) and creation order ID (<code className="font-mono">API-CF-BATCH-001696</code>).
            </li>
            <li>
              <code className="rounded bg-emerald-100/70 px-1 py-0.5 font-mono dark:bg-emerald-900/50">orderId</code>: The individual line item order ID (e.g. <code className="font-mono">API-46551</code>).
            </li>
          </ul>
        </div>

        <div className="mt-4">
          <p className="text-xs font-semibold text-slate-500">Example Webhook Payload (<code className="font-mono text-emerald-600 dark:text-emerald-400">order.completed</code>):</p>
          <pre className="mt-2 overflow-x-auto rounded-xl bg-slate-950 p-4 font-mono text-xs text-slate-200">
{`{
  "event": "order.completed",
  "timestamp": "2026-10-06T07:15:00.000Z",
  "data": {
    "orderId": "API-46551",
    "reference": "ORD-10001",
    "batchCode": "CF-BATCH-001696",
    "batchOrderId": "API-CF-BATCH-001696",
    "network": "MTN",
    "gbAmount": 1,
    "amount": 3.50,
    "phoneNumber": "0241234567",
    "status": "COMPLETED",
    "failureReason": null,
    "createdAt": "2026-10-06T07:10:00.000Z",
    "completedAt": "2026-10-06T07:15:00.000Z"
  }
}`}
          </pre>
        </div>

        <div className="mt-4">
          <p className="text-xs font-semibold text-slate-500">Example Webhook Payload (<code className="font-mono text-amber-600 dark:text-amber-400">report.not_received.resolved</code>):</p>
          <pre className="mt-2 overflow-x-auto rounded-xl bg-slate-950 p-4 font-mono text-xs text-slate-200">
{`{
  "event": "report.not_received.resolved",
  "timestamp": "2026-11-03T13:15:00.000Z",
  "data": {
    "reportId": "NR-00124",
    "orderId": "API-839201",
    "status": "resolved",
    "adminNotes": "Verified delivered via carrier gateway logs",
    "evidenceUrl": "https://api.tskconnect.com/api/reports/not-received/123/proof",
    "resolutionDate": "2026-11-03T13:15:00.000Z"
  }
}`}
          </pre>
        </div>
      </div>

      {/* Error Codes Reference */}
      <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <h3 className="text-base font-bold">Standardized Error Codes</h3>
        <p className="mt-1 text-xs text-slate-500">All error responses share a consistent structure:</p>
        <pre className="mt-3 overflow-x-auto rounded-xl bg-slate-950 p-4 font-mono text-xs text-slate-200">
{`{
  "success": false,
  "error": {
    "code": "INVALID_RECIPIENT",
    "message": "The recipient number is invalid. Enter a valid Ghanaian mobile number e.g. 0241234567"
  },
  "requestId": "req_839201"
}`}
        </pre>

        <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2 text-xs">
          <div className="rounded-xl border border-slate-100 p-3 dark:border-slate-800">
            <span className="font-mono font-bold text-red-500">UNAUTHORIZED</span>
            <p className="text-slate-500">401 — Missing or invalid API key.</p>
          </div>
          <div className="rounded-xl border border-slate-100 p-3 dark:border-slate-800">
            <span className="font-mono font-bold text-red-500">FORBIDDEN</span>
            <p className="text-slate-500">403 — Insufficient scope, unapproved application, or disabled key.</p>
          </div>
          <div className="rounded-xl border border-slate-100 p-3 dark:border-slate-800">
            <span className="font-mono font-bold text-amber-500">INVALID_RECIPIENT</span>
            <p className="text-slate-500">400 — Number does not match Ghanaian carrier format.</p>
          </div>
          <div className="rounded-xl border border-slate-100 p-3 dark:border-slate-800">
            <span className="font-mono font-bold text-amber-500">INVALID_PACKAGE</span>
            <p className="text-slate-500">400 — Package does not exist or is currently inactive.</p>
          </div>
          <div className="rounded-xl border border-slate-100 p-3 dark:border-slate-800">
            <span className="font-mono font-bold text-amber-500">INSUFFICIENT_BALANCE</span>
            <p className="text-slate-500">402 — Account wallet balance is insufficient for this bundle.</p>
          </div>
          <div className="rounded-xl border border-slate-100 p-3 dark:border-slate-800">
            <span className="font-mono font-bold text-amber-500">DUPLICATE_REQUEST</span>
            <p className="text-slate-500">409 — External reference or Idempotency-Key collision.</p>
          </div>
          <div className="rounded-xl border border-slate-100 p-3 dark:border-slate-800">
            <span className="font-mono font-bold text-purple-500">RATE_LIMIT_EXCEEDED</span>
            <p className="text-slate-500">429 — Request limit per minute exceeded.</p>
          </div>
          <div className="rounded-xl border border-slate-100 p-3 dark:border-slate-800">
            <span className="font-mono font-bold text-purple-500">ORDER_PROCESSING_UNAVAILABLE</span>
            <p className="text-slate-500">503 — System maintenance or temporary carrier outage.</p>
          </div>
        </div>
      </div>
    </div>
  );
}
