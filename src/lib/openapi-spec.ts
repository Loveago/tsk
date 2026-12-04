export const openApiSpec = {
  openapi: "3.1.0",
  info: {
    title: "Tskconnect Developer API Platform",
    version: "1.0.0",
    description:
      "Production-ready developer API for Tskconnect. Automate Ghanaian mobile data bundles (MTN, Telecel, AirtelTigo) directly from your applications, reseller stores, websites, and platforms.",
    contact: {
      name: "Tskconnect Developer Support",
      url: "/",
    },
  },
  servers: [
    {
      url: "/v1",
      description: "Relative API Endpoint",
    },
  ],
  components: {
    securitySchemes: {
      bearerAuth: {
        type: "http",
        scheme: "bearer",
        bearerFormat: "API Key (e.g. ck_live_... or ck_test_...)",
        description: "Authenticate by providing your Bearer API key in the Authorization header.",
      },
    },
    schemas: {
      ApiResponseSuccess: {
        type: "object",
        properties: {
          success: { type: "boolean", example: true },
          data: { type: "object" },
          requestId: { type: "string", example: "req_9f8e7d6c5b" },
        },
        required: ["success", "data", "requestId"],
      },
      ApiResponseError: {
        type: "object",
        properties: {
          success: { type: "boolean", example: false },
          error: {
            type: "object",
            properties: {
              code: { type: "string", example: "INVALID_RECIPIENT" },
              message: { type: "string", example: "The recipient number is invalid." },
            },
            required: ["code", "message"],
          },
          requestId: { type: "string", example: "req_9f8e7d6c5b" },
        },
        required: ["success", "error", "requestId"],
      },
      Network: {
        type: "object",
        properties: {
          id: { type: "string", example: "mtn" },
          name: { type: "string", example: "MTN" },
          status: { type: "string", enum: ["AVAILABLE", "UNAVAILABLE"], example: "AVAILABLE" },
        },
      },
      Package: {
        type: "object",
        properties: {
          id: { type: "string", example: "mtn-1gb" },
          packageId: { type: "string", example: "clxyz12345" },
          network: { type: "string", enum: ["MTN", "TELECEL", "AIRTELTIGO"], example: "MTN" },
          name: { type: "string", example: "MTN 1GB" },
          dataGb: { type: "number", example: 1 },
          price: { type: "number", example: 3.8 },
          currency: { type: "string", example: "GHS" },
          available: { type: "boolean", example: true },
        },
      },
      CreateOrderRequest: {
        type: "object",
        required: ["packageId", "recipient"],
        properties: {
          network: { type: "string", enum: ["MTN", "TELECEL", "AIRTELTIGO"], example: "MTN" },
          packageId: { type: "string", example: "mtn-1gb" },
          recipient: { type: "string", example: "0241234567" },
          reference: { type: "string", example: "SHOP-ORD-10001" },
        },
      },
      BatchOrderEntry: {
        type: "object",
        required: ["number", "allocationGB"],
        properties: {
          number: { type: "string", example: "0541234567", description: "Recipient Ghanaian mobile phone number" },
          allocationGB: { type: "number", example: 5, description: "Data allocation volume in GB" },
        },
      },
      FilteredOutEntry: {
        type: "object",
        properties: {
          number: { type: "string", example: "0240000000" },
          allocationGB: { type: "number", example: 5 },
          reason: { type: "string", example: "Number is blocked by provider" },
          type: { type: "string", enum: ["blocked", "invalid", "duplicate", "in_flight", "unavailable"], example: "blocked" },
        },
      },
      BatchOrderRequest: {
        type: "object",
        required: ["entries"],
        properties: {
          externalReference: { type: "string", example: "invoice-20260903-batch-001" },
          reference: { type: "string", example: "invoice-20260903-batch-001" },
          network: { type: "string", enum: ["MTN", "TELECEL", "AIRTELTIGO"], example: "MTN" },
          callbackUrl: { type: "string", example: "https://partner.example.com/webhooks/orders" },
          callbackSigningSecret: { type: "string", example: "partner-secret-key" },
          entries: {
            type: "array",
            items: { $ref: "#/components/schemas/BatchOrderEntry" },
            example: [
              { number: "0541234567", allocationGB: 5 },
              { number: "0541234568", allocationGB: 10 },
            ],
          },
        },
      },
      BatchOrderResponse: {
        type: "object",
        properties: {
          orderId: { type: "string", example: "API-CF-BATCH-000185" },
          batchCode: { type: "string", example: "CF-BATCH-000185" },
          externalReference: { type: "string", example: "invoice-20260903-batch-001" },
          status: { type: "string", enum: ["pending", "processing", "processed", "failed"], example: "pending" },
          cost: { type: "number", example: 55.0 },
          estimatedCost: { type: "number", example: 55.0 },
          totalCount: { type: "integer", example: 2 },
          processedCount: { type: "integer", example: 0 },
          reused: { type: "boolean", example: false },
          message: { type: "string", example: "Order submitted successfully" },
          entries: {
            type: "array",
            items: {
              type: "object",
              properties: {
                id: { type: "integer", example: 101 },
                number: { type: "string", example: "0541234567" },
                allocationGB: { type: "number", example: 5 },
                status: { type: "string", example: "pending" },
              },
            },
          },
          filteredOutEntries: {
            type: "array",
            items: { $ref: "#/components/schemas/FilteredOutEntry" },
          },
          order: {
            type: "object",
            properties: {
              orderId: { type: "string", example: "API-CF-BATCH-000185" },
              externalReference: { type: "string", example: "invoice-20260903-batch-001" },
              status: { type: "string", example: "pending" },
              totalCount: { type: "integer", example: 2 },
              processedCount: { type: "integer", example: 0 },
              createdAt: { type: "string", format: "date-time" },
              updatedAt: { type: "string", format: "date-time" },
              entries: { type: "array", items: { type: "object" } },
            },
          },
        },
      },
      Order: {
        type: "object",
        properties: {
          orderId: { type: "string", example: "API-839201" },
          batchCode: { type: "string", example: "CF-BATCH-000185", nullable: true },
          batchOrderId: { type: "string", example: "API-CF-BATCH-000185", nullable: true },
          reference: { type: "string", example: "SHOP-ORD-10001" },
          network: { type: "string", example: "MTN" },
          package: { type: "string", example: "1GB" },
          recipient: { type: "string", example: "0241234567" },
          amount: { type: "number", example: 3.8 },
          status: {
            type: "string",
            enum: ["PENDING", "PROCESSING", "COMPLETED", "FAILED", "CANCELLED", "TEST_COMPLETED"],
            example: "COMPLETED",
          },
          createdAt: { type: "string", format: "date-time" },
          completedAt: { type: "string", format: "date-time", nullable: true },
        },
      },
      BulkStatusRequest: {
        type: "object",
        required: ["orderIds"],
        properties: {
          orderIds: {
            type: "array",
            items: { type: "string" },
            example: ["API-839201", "API-839202"],
          },
        },
      },
      Balance: {
        type: "object",
        properties: {
          balance: { type: "number", example: 150.75 },
          currency: { type: "string", example: "GHS" },
          environment: { type: "string", example: "PRODUCTION" },
        },
      },
      WebhookConfig: {
        type: "object",
        required: ["url"],
        properties: {
          id: { type: "string", description: "Existing webhook ID to update (omit to create or upsert)" },
          name: { type: "string", example: "Website A", description: "Optional label for this webhook" },
          credentialId: { type: "string", nullable: true, description: "Optional API key ID to scope deliveries only to orders placed with that key (null = all keys)" },
          scopeToKey: { type: "boolean", default: false, description: "If true, automatically scopes this webhook to the API key used in the request" },
          createNew: { type: "boolean", default: false, description: "If true, always creates a new webhook instead of updating an existing one (up to 10 per account)" },
          url: { type: "string", example: "https://your-domain.com/webhooks/tskconnect" },
          events: {
            type: "array",
            items: { type: "string" },
            example: ["order.created", "order.completed", "order.failed"],
          },
          active: { type: "boolean", default: true },
          rotateSecret: { type: "boolean", default: false },
        },
      },
      WebhookEventPayload: {
        type: "object",
        description: "Payload delivered to your webhook URL on order lifecycle events",
        properties: {
          event: {
            type: "string",
            example: "order.completed",
            enum: [
              "order.created",
              "order.processing",
              "order.completed",
              "order.failed",
              "order.cancelled",
              "report.not_received.submitted",
              "report.not_received.confirmed_sent",
              "report.not_received.resolved",
            ],
          },
          timestamp: { type: "string", format: "date-time" },
          data: {
            type: "object",
            properties: {
              orderId: { type: "string", example: "API-46551", description: "Individual order ID" },
              reference: { type: "string", example: "ORD-10001", description: "Client external reference preserved from order creation" },
              batchCode: { type: "string", example: "CF-BATCH-001696", nullable: true, description: "Parent batch code if submitted as a batch" },
              batchOrderId: { type: "string", example: "API-CF-BATCH-001696", nullable: true, description: "Parent batch order ID matching initial batch order.created event" },
              network: { type: "string", example: "MTN" },
              gbAmount: { type: "number", example: 1 },
              amount: { type: "number", example: 3.5 },
              phoneNumber: { type: "string", example: "0241234567" },
              status: { type: "string", example: "COMPLETED" },
              failureReason: { type: "string", nullable: true, example: null },
              createdAt: { type: "string", format: "date-time" },
              completedAt: { type: "string", format: "date-time", nullable: true },
            },
          },
        },
      },
      NumberVerifyRequest: {
        type: "object",
        required: ["numbers"],
        properties: {
          numbers: {
            type: "array",
            items: { type: "string" },
            minItems: 1,
            maxItems: 100,
            example: ["0241234567", "0201234567", "0261234567"],
            description: "List of Ghanaian phone numbers to verify (max 100 per request). Accepts 0XXXXXXXXX, +233XXXXXXXXX, or 233XXXXXXXXX formats.",
          },
          network: {
            type: "string",
            enum: ["MTN", "TELECEL", "AIRTELTIGO"],
            example: "MTN",
            description: "Optional target network to check verification for. If querying ported numbers for MTN, set network to 'MTN'.",
          },
        },
      },
      NumberVerifyResult: {
        type: "object",
        properties: {
          verified: {
            type: "array",
            items: { type: "string" },
            example: ["0241234567"],
            description: "List of valid numbers that are verified and ready for ordering",
          },
          unverified: {
            type: "array",
            items: { type: "string" },
            example: ["0549999999"],
            description: "List of valid MTN numbers that are not yet in the verified database",
          },
          invalid: {
            type: "array",
            items: { type: "string" },
            example: ["not-a-number"],
            description: "List of input strings that could not be parsed as valid Ghanaian phone numbers",
          },
          results: {
            type: "array",
            items: {
              type: "object",
              properties: {
                number:          { type: "string", example: "0241234567", description: "Normalized 10-digit Ghanaian number" },
                network:         { type: "string", nullable: true, enum: ["MTN", "TELECEL", "AIRTELTIGO", null], example: "MTN" },
                valid:           { type: "boolean", example: true, description: "Whether the number is a valid Ghanaian mobile number" },
                verified:        { type: "boolean", example: true, description: "Whether the number exists in our verified database" },
                canOrder:        { type: "boolean", example: true, description: "Whether an order can currently be placed for this number" },
                isPorted:        { type: "boolean", example: false, description: "Whether this number is ported to MTN from another network" },
                originalNetwork: { type: "string", nullable: true, example: "TELECEL", description: "Original network based on phone prefix if ported" },
                note:            { type: "string", nullable: true, example: "Sandbox mode: all valid MTN numbers are treated as verified" },
              },
            },
          },
          summary: {
            type: "object",
            properties: {
              total:      { type: "integer", example: 3 },
              verified:   { type: "integer", example: 2 },
              unverified: { type: "integer", example: 0 },
              invalid:    { type: "integer", example: 1 },
            },
          },
        },
      },
      ReportNotReceivedRequest: {
        type: "object",
        description: "Payload to report an order or order entry as not received",
        properties: {
          orderId: { type: "string", description: "Order ID (e.g. API-839201) or batch code", example: "API-839201" },
          orderEntryId: { type: "integer", description: "Target entry ID for multi-entry batch orders", example: 91234 },
          number: { type: "string", description: "Recipient phone number", example: "0541234567" },
          allocationGb: { type: "number", description: "Data bundle size in GB", example: 5 },
          reason: { type: "string", description: "Customer-provided dispute reason", example: "Customer confirmed data not received after 2 hours" },
          customerNote: { type: "string", description: "Additional context or customer notes", example: "Disputed via customer care portal" },
        },
      },
      ReportNotReceivedResponse: {
        type: "object",
        properties: {
          success: { type: "boolean", example: true },
          report: {
            type: "object",
            properties: {
              reportId: { type: "string", example: "NR-00124" },
              orderId: { type: "string", example: "API-839201" },
              orderEntryId: { type: "integer", example: 839201 },
              number: { type: "string", example: "0541234567" },
              allocationGb: { type: "number", example: 5 },
              status: {
                type: "string",
                example: "pending_resolution",
                enum: ["pending_resolution", "confirmed_sent", "resolved", "cancelled", "refunded"],
              },
              reportDate: { type: "string", format: "date-time" },
              adminNotes: { type: "string", nullable: true, example: "Customer reported not received; investigation started" },
              evidenceUrl: { type: "string", nullable: true, example: null },
            },
          },
          message: { type: "string", example: "Not received report submitted successfully" },
        },
      },
      NotReceivedStatusResponse: {
        type: "object",
        properties: {
          success: { type: "boolean", example: true },
          orderId: { type: "string", example: "API-839201" },
          count: { type: "integer", example: 1 },
          reports: {
            type: "array",
            items: {
              type: "object",
              properties: {
                reportId: { type: "string", example: "NR-00124" },
                orderId: { type: "string", example: "API-839201" },
                orderEntryId: { type: "integer", example: 839201 },
                number: { type: "string", example: "0541234567" },
                allocationGb: { type: "number", example: 5 },
                status: {
                  type: "string",
                  example: "resolved",
                  enum: ["pending_resolution", "confirmed_sent", "resolved", "cancelled", "refunded"],
                },
                reason: { type: "string", example: "Customer reported data not received" },
                reportDate: { type: "string", format: "date-time" },
                resolutionDate: { type: "string", format: "date-time", nullable: true },
                adminNotes: { type: "string", nullable: true, example: "Verified and confirmed delivered via provider logs" },
                evidenceUrl: { type: "string", nullable: true, example: "https://api.tskconnect.com/api/reports/not-received/123/proof" },
              },
            },
          },
        },
      },
    },
  },
  security: [{ bearerAuth: [] }],
  paths: {
    "/numbers/verify": {
      post: {
        summary: "Verify Phone Numbers",
        description:
          "Check whether one or more Ghanaian mobile phone numbers are present in our verified database **before placing an order**. " +
          "Use this endpoint to pre-screen recipients and surface actionable status to your users before they hit the ordering flow.\n\n" +
          "**MTN only**: MTN numbers are subject to a verification gate — they must appear in our verified database for an order to succeed when verification is enabled. " +
          "Telecel and AirtelTigo numbers always return `verified: true`.\n\n" +
          "**Sandbox mode**: All valid MTN numbers are treated as verified so you can test ordering flows without real DB entries.\n\n" +
          "**Batch**: Up to **100 numbers** per request. Split larger lists into batches.",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/NumberVerifyRequest" },
              examples: {
                mixed: {
                  summary: "Mixed networks and an invalid number",
                  value: { numbers: ["0241234567", "0201234567", "0261234567", "not-a-number"] },
                },
                single: {
                  summary: "Single MTN number",
                  value: { numbers: ["0541234567"] },
                },
                international: {
                  summary: "International format (+233)",
                  value: { numbers: ["+233241234567", "+233201234567"] },
                },
              },
            },
          },
        },
        responses: {
          "200": {
            description: "Verification results for each number",
            content: {
              "application/json": {
                schema: {
                  allOf: [
                    { $ref: "#/components/schemas/ApiResponseSuccess" },
                    {
                      type: "object",
                      properties: {
                        data: { $ref: "#/components/schemas/NumberVerifyResult" },
                      },
                    },
                  ],
                },
                example: {
                  success: true,
                  requestId: "req_4f2a1b3c",
                  data: {
                    results: [
                      { number: "0241234567", network: "MTN",       valid: true,  verified: true,  canOrder: true  },
                      { number: "0201234567", network: "TELECEL",   valid: true,  verified: true,  canOrder: true,  note: "TELECEL numbers do not require pre-verification" },
                      { number: "0261234567", network: "AIRTELTIGO",valid: true,  verified: true,  canOrder: true,  note: "AIRTELTIGO numbers do not require pre-verification" },
                      { number: "not-a-number", network: null,     valid: false, verified: false, canOrder: false, note: "Invalid Ghanaian phone number. Accepted formats: 0241234567, +233241234567, 233241234567" },
                    ],
                    summary: { total: 4, verified: 3, unverified: 0, invalid: 1 },
                  },
                },
              },
            },
          },
          "400": {
            description: "Bad request — missing or malformed numbers array",
            content: { "application/json": { schema: { $ref: "#/components/schemas/ApiResponseError" } } },
          },
          "401": {
            description: "Missing or invalid API key",
            content: { "application/json": { schema: { $ref: "#/components/schemas/ApiResponseError" } } },
          },
          "403": {
            description: "Insufficient scope (requires numbers:verify)",
            content: { "application/json": { schema: { $ref: "#/components/schemas/ApiResponseError" } } },
          },
          "429": {
            description: "Rate limit exceeded",
            content: { "application/json": { schema: { $ref: "#/components/schemas/ApiResponseError" } } },
          },
        },
      },
      get: {
        summary: "Verify Phone Numbers via Query Parameter",
        description: "Alternative query-parameter based verification. Pass a single number (?number=0241234567) or comma-separated list (?numbers=0241234567,0201234567).",
        parameters: [
          {
            name: "number",
            in: "query",
            required: false,
            schema: { type: "string", example: "0241234567" },
            description: "Single Ghanaian phone number to verify",
          },
          {
            name: "numbers",
            in: "query",
            required: false,
            schema: { type: "string", example: "0241234567,0201234567" },
            description: "Comma-separated list of Ghanaian phone numbers to verify",
          },
          {
            name: "network",
            in: "query",
            required: false,
            schema: { type: "string", enum: ["MTN", "TELECEL", "AIRTELTIGO"], example: "MTN" },
            description: "Optional target network to verify against (e.g. check if a ported number is verified for MTN)",
          },
        ],
        responses: {
          "200": {
            description: "Verification results",
            content: {
              "application/json": {
                schema: {
                  allOf: [
                    { $ref: "#/components/schemas/ApiResponseSuccess" },
                    {
                      type: "object",
                      properties: {
                        data: { $ref: "#/components/schemas/NumberVerifyResult" },
                      },
                    },
                  ],
                },
              },
            },
          },
          "400": {
            description: "Bad request — missing number or numbers query parameter",
            content: { "application/json": { schema: { $ref: "#/components/schemas/ApiResponseError" } } },
          },
          "401": {
            description: "Missing or invalid API key",
            content: { "application/json": { schema: { $ref: "#/components/schemas/ApiResponseError" } } },
          },
          "403": {
            description: "Insufficient scope (requires numbers:verify)",
            content: { "application/json": { schema: { $ref: "#/components/schemas/ApiResponseError" } } },
          },
          "429": {
            description: "Rate limit exceeded",
            content: { "application/json": { schema: { $ref: "#/components/schemas/ApiResponseError" } } },
          },
        },
      },
    },
    "/networks": {
      get: {
        summary: "Retrieve Supported Networks",
        description: "Returns all supported mobile data networks with current availability status.",
        responses: {
          "200": {
            description: "List of networks",
            content: { "application/json": { schema: { $ref: "#/components/schemas/ApiResponseSuccess" } } },
          },
        },
      },
    },
    "/networks/status": {
      get: {
        summary: "Retrieve Network Availability Status",
        description: "Returns real-time health, order processing, and maintenance status for each network.",
        responses: {
          "200": {
            description: "Network health statuses",
            content: { "application/json": { schema: { $ref: "#/components/schemas/ApiResponseSuccess" } } },
          },
        },
      },
    },
    "/packages": {
      get: {
        summary: "Retrieve Data Packages",
        description: "Returns master data bundles with live pricing configured for your account tier.",
        parameters: [
          {
            name: "network",
            in: "query",
            schema: { type: "string", enum: ["mtn", "telecel", "airteltigo"] },
            description: "Filter packages by network provider",
          },
          {
            name: "available",
            in: "query",
            schema: { type: "boolean" },
            description: "Filter by availability status",
          },
        ],
        responses: {
          "200": {
            description: "Available packages catalog",
            content: { "application/json": { schema: { $ref: "#/components/schemas/ApiResponseSuccess" } } },
          },
        },
      },
    },
    "/orders": {
      get: {
        summary: "List Order History",
        description: "Returns paginated orders created through the API for your account.",
        parameters: [
          { name: "page", in: "query", schema: { type: "integer", default: 1 } },
          { name: "limit", in: "query", schema: { type: "integer", default: 20 } },
          { name: "status", in: "query", schema: { type: "string" } },
          { name: "network", in: "query", schema: { type: "string" } },
          { name: "reference", in: "query", schema: { type: "string" } },
          { name: "recipient", in: "query", schema: { type: "string" } },
        ],
        responses: {
          "200": {
            description: "Paginated order records",
            content: { "application/json": { schema: { $ref: "#/components/schemas/ApiResponseSuccess" } } },
          },
        },
      },
      post: {
        summary: "Create Data Order (Single or Batch)",
        description:
          "Creates and queues a new mobile data order. Accepts either a single order payload (`recipient`, `packageId`) or a batch order payload (`entries: [{ number, allocationGB }]`). Automatically filters blocked/invalid numbers. Requires Idempotency-Key header for safe retries.",
        parameters: [
          {
            name: "Idempotency-Key",
            in: "header",
            required: false,
            schema: { type: "string" },
            description: "Unique string to prevent duplicate orders on network timeouts/retries.",
          },
        ],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                oneOf: [
                  { $ref: "#/components/schemas/CreateOrderRequest" },
                  { $ref: "#/components/schemas/BatchOrderRequest" },
                ],
              },
            },
          },
        },
        responses: {
          "201": {
            description: "Order accepted (returns single order or batch payload)",
            content: { "application/json": { schema: { $ref: "#/components/schemas/ApiResponseSuccess" } } },
          },
          "400": { content: { "application/json": { schema: { $ref: "#/components/schemas/ApiResponseError" } } } },
          "402": { content: { "application/json": { schema: { $ref: "#/components/schemas/ApiResponseError" } } } },
          "409": { content: { "application/json": { schema: { $ref: "#/components/schemas/ApiResponseError" } } } },
          "503": { content: { "application/json": { schema: { $ref: "#/components/schemas/ApiResponseError" } } } },
        },
      },
    },
    "/orders/batch": {
      post: {
        summary: "Submit Batch Order",
        description:
          "Dedicated endpoint to submit batch data orders for multiple recipients. Accepts an array of `entries: [{ number, allocationGB }]`. Blocked or invalid numbers are automatically segregated into `filteredOutEntries`. If at least one valid entry exists, 201 Created is returned.",
        parameters: [
          {
            name: "Idempotency-Key",
            in: "header",
            required: false,
            schema: { type: "string" },
            description: "Unique key to ensure idempotent submission.",
          },
        ],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/BatchOrderRequest" },
            },
          },
        },
        responses: {
          "201": {
            description: "Batch order created",
            content: { "application/json": { schema: { $ref: "#/components/schemas/ApiResponseSuccess" } } },
          },
          "400": { content: { "application/json": { schema: { $ref: "#/components/schemas/ApiResponseError" } } } },
          "402": { content: { "application/json": { schema: { $ref: "#/components/schemas/ApiResponseError" } } } },
          "409": { content: { "application/json": { schema: { $ref: "#/components/schemas/ApiResponseError" } } } },
          "503": { content: { "application/json": { schema: { $ref: "#/components/schemas/ApiResponseError" } } } },
        },
      },
    },
    "/orders/{id}": {
      get: {
        summary: "Get Order by ID",
        description: "Fetches details and status of an order created by your account.",
        parameters: [
          {
            name: "id",
            in: "path",
            required: true,
            schema: { type: "string" },
            description: "The Tskconnect order ID, e.g. API-839201 or 839201",
          },
        ],
        responses: {
          "200": {
            description: "Order record details",
            content: { "application/json": { schema: { $ref: "#/components/schemas/ApiResponseSuccess" } } },
          },
          "404": { content: { "application/json": { schema: { $ref: "#/components/schemas/ApiResponseError" } } } },
        },
      },
    },
    "/orders/reference/{reference}": {
      get: {
        summary: "Get Order by External Reference",
        description: "Retrieves an order using your own external reference string.",
        parameters: [
          {
            name: "reference",
            in: "path",
            required: true,
            schema: { type: "string" },
            description: "External reference supplied when the order was created.",
          },
        ],
        responses: {
          "200": {
            description: "Order record details",
            content: { "application/json": { schema: { $ref: "#/components/schemas/ApiResponseSuccess" } } },
          },
          "404": { content: { "application/json": { schema: { $ref: "#/components/schemas/ApiResponseError" } } } },
        },
      },
    },
    "/orders/status": {
      post: {
        summary: "Bulk Order Status",
        description: "Checks current status for up to 100 order IDs in a single request.",
        requestBody: {
          required: true,
          content: { "application/json": { schema: { $ref: "#/components/schemas/BulkStatusRequest" } } },
        },
        responses: {
          "200": {
            description: "Array of order status results",
            content: { "application/json": { schema: { $ref: "#/components/schemas/ApiResponseSuccess" } } },
          },
        },
      },
    },
    "/orders/{id}/not-received": {
      post: {
        summary: "Report Order Not Received",
        description:
          "Submit a 'Not Received' dispute report when a customer reports their data was not delivered. " +
          "Can be submitted for single orders or specific entries in a batch order. Must be submitted within the active reporting window (default 24h).",
        parameters: [
          {
            name: "id",
            in: "path",
            required: true,
            schema: { type: "string" },
            description: "The order ID (e.g. API-839201 or 839201) or batch code (e.g. API-CF-BATCH-000185)",
          },
        ],
        requestBody: {
          required: false,
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/ReportNotReceivedRequest" },
            },
          },
        },
        responses: {
          "201": {
            description: "Not received report filed successfully",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/ReportNotReceivedResponse" },
              },
            },
          },
          "400": { content: { "application/json": { schema: { $ref: "#/components/schemas/ApiResponseError" } } } },
          "401": { content: { "application/json": { schema: { $ref: "#/components/schemas/ApiResponseError" } } } },
          "404": { content: { "application/json": { schema: { $ref: "#/components/schemas/ApiResponseError" } } } },
          "409": {
            description: "Conflict: active report already exists or reporting window expired",
            content: { "application/json": { schema: { $ref: "#/components/schemas/ApiResponseError" } } },
          },
          "500": { content: { "application/json": { schema: { $ref: "#/components/schemas/ApiResponseError" } } } },
        },
      },
      get: {
        summary: "Get Not Received Report Status",
        description: "Retrieves the dispute status, resolution notes, and evidence URL for any not-received reports filed on this order.",
        parameters: [
          {
            name: "id",
            in: "path",
            required: true,
            schema: { type: "string" },
            description: "The order ID or batch code",
          },
        ],
        responses: {
          "200": {
            description: "Dispute reports and status details",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/NotReceivedStatusResponse" },
              },
            },
          },
          "401": { content: { "application/json": { schema: { $ref: "#/components/schemas/ApiResponseError" } } } },
          "404": { content: { "application/json": { schema: { $ref: "#/components/schemas/ApiResponseError" } } } },
          "500": { content: { "application/json": { schema: { $ref: "#/components/schemas/ApiResponseError" } } } },
        },
      },
    },
    "/orders/not-received": {
      post: {
        summary: "Report Not Received (Body-Centric)",
        description: "Alternate endpoint that accepts orderId in the request body instead of the URL path.",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/ReportNotReceivedRequest" },
            },
          },
        },
        responses: {
          "201": {
            description: "Report filed successfully",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/ReportNotReceivedResponse" },
              },
            },
          },
          "400": { content: { "application/json": { schema: { $ref: "#/components/schemas/ApiResponseError" } } } },
          "401": { content: { "application/json": { schema: { $ref: "#/components/schemas/ApiResponseError" } } } },
          "404": { content: { "application/json": { schema: { $ref: "#/components/schemas/ApiResponseError" } } } },
          "409": { content: { "application/json": { schema: { $ref: "#/components/schemas/ApiResponseError" } } } },
          "500": { content: { "application/json": { schema: { $ref: "#/components/schemas/ApiResponseError" } } } },
        },
      },
    },
    "/balance": {
      get: {
        summary: "Check Account Wallet Balance",
        description: "Returns your current Tskconnect wallet balance in GHS.",
        responses: {
          "200": {
            description: "Wallet balance amount",
            content: { "application/json": { schema: { $ref: "#/components/schemas/ApiResponseSuccess" } } },
          },
        },
      },
    },
    "/webhooks": {
      get: {
        summary: "List Webhook Settings and Recent Deliveries",
        description: "Returns all configured webhooks (up to 10 per account), API key scopes, active events, and recent delivery attempts.",
        responses: {
          "200": {
            description: "Webhook configurations",
            content: { "application/json": { schema: { $ref: "#/components/schemas/ApiResponseSuccess" } } },
          },
        },
      },
      post: {
        summary: "Create or Update Webhook",
        description: "Creates or updates a webhook endpoint URL, optional API key scope (credentialId), and event subscriptions. Generates an HMAC SHA-256 signing secret.",
        requestBody: {
          required: true,
          content: { "application/json": { schema: { $ref: "#/components/schemas/WebhookConfig" } } },
        },
        responses: {
          "200": {
            description: "Created/updated webhook configuration and secret",
            content: { "application/json": { schema: { $ref: "#/components/schemas/ApiResponseSuccess" } } },
          },
        },
      },
      delete: {
        summary: "Delete a Webhook",
        description: "Deletes a specific webhook endpoint by id (?id=... or JSON { id }).",
        parameters: [
          { name: "id", in: "query", required: true, schema: { type: "string" } },
        ],
        responses: {
          "200": {
            description: "Webhook deleted",
            content: { "application/json": { schema: { $ref: "#/components/schemas/ApiResponseSuccess" } } },
          },
        },
      },
    },
    "/webhooks/test": {
      post: {
        summary: "Send Test Webhook",
        description: "Sends a test webhook delivery immediately to verify your endpoint handler and signature verification.",
        responses: {
          "200": {
            description: "Test delivery result",
            content: { "application/json": { schema: { $ref: "#/components/schemas/ApiResponseSuccess" } } },
          },
        },
      },
    },
    "/status": {
      get: {
        summary: "API System Status",
        description: "Public health check of API platform and carrier networks.",
        responses: {
          "200": {
            description: "System health check result",
            content: { "application/json": { schema: { $ref: "#/components/schemas/ApiResponseSuccess" } } },
          },
        },
      },
    },
    "/request-id": {
      get: {
        summary: "Generate or Validate Request ID",
        description: "Returns a fresh or validated unique X-Request-ID for diagnostic tracing.",
        responses: {
          "200": {
            description: "Request ID result",
            content: { "application/json": { schema: { $ref: "#/components/schemas/ApiResponseSuccess" } } },
          },
        },
      },
    },
  },
};

/**
 * Returns the OpenAPI specification customized with the dynamic origin of the deployment/host.
 */
export function getOpenApiSpec(origin?: string) {
  const cleanOrigin = origin ? origin.replace(/\/$/, "") : "";
  const serverUrl = cleanOrigin ? `${cleanOrigin}/v1` : "/v1";
  return {
    ...openApiSpec,
    info: {
      ...openApiSpec.info,
      contact: {
        ...openApiSpec.info.contact,
        url: cleanOrigin || openApiSpec.info.contact.url,
      },
    },
    servers: [
      {
        url: serverUrl,
        description: cleanOrigin ? "Current API Host" : "Production API Server",
      },
      {
        url: "/v1",
        description: "Relative API Endpoint",
      },
    ],
  };
}

