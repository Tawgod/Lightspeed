# PO label print host interface

The existing shared `receiving` session may expose `detail.labels.preparePdf`
only after the host has connected and authorized the existing label renderer
and all required read services. Without this port the PDF button remains
disabled. No separate label PIN or browser credential is introduced.

`preparePdf({poId,selections,templateId,startRow,startCol,customText})` returns
a nonempty `application/pdf` Blob. Each selection is exactly
`{lineId,productId,quantity}`. The UI accepts whole nonnegative quantities,
a maximum of 1,000 labels and only the existing Avery 5960 sheet geometry.
The browser sends no price, customer name, allocation, identity or authority.

The server must bind the current session and authorized scope, independently
retrieve and verify the exact PO, line/product mapping, current SKU and retail
price, and complete line-specific special-order allocations/customer names.
It must reject unknown or inconsistent evidence, duplicate lines, out-of-range
quantities and unapproved template values. Use the existing renderer and
template, and enforce bounds server-side. Never default unknown price or
allocation to zero, infer receipt, change stock or send notifications.

This PO-only consumer does not connect the selected-product printing workflow.
The host must add it through the same verified renderer and current catalog
evidence before treating the entire label tool as complete. Both workflows
require browser, real-data and physical printer acceptance.
