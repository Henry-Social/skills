---
name: use-henry
description: >-
  How to shop with Henry's MCP tools: search products across merchants, poll
  async jobs, read product details and variants, build universal carts, hand
  off to hosted checkout, and check orders. Use whenever Henry tools
  (productSearch, cartCreate, ordersList, …) are connected and the user wants
  to find, compare, or buy products, build or change a cart, get a checkout
  link, or check an order, even if they don't name Henry. Read this BEFORE
  calling any Henry tool.
---

# Use Henry's commerce tools

Henry's MCP server (`https://mcp.henrylabs.ai/mcp`) exposes one tool per Henry
API operation. Every tool's own description and input schema are the source of
truth for parameters; this skill covers the flow between them and the rules
that keep results honest.

## Find the tools

Clients prefix MCP tool names differently (`mcp__henry__productSearch`,
`henry.productSearch`, …), so match by **suffix** and never hardcode a prefix.

| Task | Tools |
| --- | --- |
| Search products | `productSearch` → `productSearchStatus` |
| Product details and variants | `productDetails` → `productDetailsStatus` |
| Carts | `cartCreate`, `cartFetch`, `cartList`, `cartAddItem`, `cartUpdateItem`, `cartRemoveItem`, `cartDelete` |
| Cart pricing (tax, shipping) | `cartDetails` → `cartDetailsStatus` |
| Orders | `ordersList`, `ordersTracking` |
| Merchant coverage | `merchantsSearch`, `merchantsRetrieve`, `merchantsList` |

Not every connection exposes every tool. ChatGPT's Henry app, for example,
only exposes search, details, carts, merchants and orders. Use what is
there and say plainly when a step needs a tool that isn't connected.

If no Henry tools are connected, stop and tell the user to install the Henry
plugin or connect `https://mcp.henrylabs.ai/mcp`
(https://docs.henrylabs.ai/v1/sdk/server/agents/skills). Never answer from
memory as if you had searched.

## Async jobs

Search, details, cart pricing and purchases are jobs. The first call returns
a `refId` and a `status` (`pending` or `processing`); its `…Status` twin
returns the job, with the data in `result` once it's done:

1. Call `productSearch` (or `productDetails`).
2. Call the `…Status` tool with `refId` every few seconds while `status` is
   `pending` or `processing`. Most searches finish within a minute.
3. Stop on any other status. `complete` has the result; `failed` has an
   `error` to report. Don't retry the same input more than once.

`cartDetails` starts one job per cart item, listed in `data.jobs`: poll every
`refId` there with `cartDetailsStatus` and combine them for the full quote.

Purchases (`cartPurchaseStatus`) can stay `processing` for up to an hour, then
settle as `complete`, `partially_complete` (check each item's `status`),
`failed`, or `cancelled`. Report whichever it settles on.

## Search well

- Pass the user's intent as `query`, and their constraints as filters when the
  schema has them (price range, merchant, country).
- Present at most 5 results as a short table: name, price with currency,
  merchant, and the product link. Use the exact values returned.
- Comparing products: fetch `productDetails` for each candidate rather than
  guessing from search snippets.

## Variants

Before adding an item, run `productDetails` on the chosen product. If it has
variants (size, color), ask the user to pick, unless they already said, and
pass the selected variant's identifiers to `cartAddItem` / `cartCreate` exactly
as returned. Never invent a variant ID.

## Carts and checkout

1. `cartCreate` with the chosen items (or `cartAddItem` on an existing cart
   the user mentioned; `cartList` / `cartFetch` to find it).
2. Show the cart: items, quantities, subtotal. Run `cartDetails` if the user
   wants tax and shipping before paying.
3. Give the user the cart's `checkoutUrl` from `cartCreate` / `cartFetch`.
   Henry's hosted checkout collects the address and payment.

Never collect card numbers, CVVs or addresses in chat. Only complete a
purchase on the user's behalf (`cartPurchase`) when that tool is connected,
the user explicitly asks you to buy, and the tool description's requirements
are met; otherwise hand off the checkout link.

## Orders

`ordersList` shows the user's orders and statuses; `ordersTracking` gives
shipment tracking for one order. Report the status as returned. Never promise
a delivery date the tool didn't give.

## Errors

| Symptom | Meaning and what to do |
| --- | --- |
| 401 / unauthorized | The key is missing or wrong. Ask the user to set `HENRY_SDK_API_KEY` (key from https://app.henrylabs.ai → Developer settings) or reconnect with OAuth. |
| Merchant not supported | Check `merchantsSearch`; offer a supported merchant. |
| Item out of stock / variant unavailable | Re-run `productDetails`; offer other variants or products. |
| Job stuck in `pending` for minutes | Tell the user Henry is still working, and offer to keep checking. |

## Ground rules

- Every product, price, link, cart and order you mention must come from a tool
  result in this conversation.
- Prices and stock change. Say "currently" and re-check before checkout if
  time has passed.
- Sandbox keys produce test checkouts and orders; say so if the user seems to
  expect a real order.
