# Shared count entry host interface

The current shared `count` session may expose `detail.countEntry` only when the
existing shared durable count service is available and authorized. No count is
stored by the browser. If the interface is missing the Count button stays
disabled. The existing search requires an employee to explicitly select an
active result; product IDs retain leading zeros.

- `getOpenCount()` returns `{sessionId,outletId,revision,state:'open'}` for an
  authorized current shared physical count, or fails. IDs are nonempty strings;
  revision is a nonnegative safe integer.
- `assertNoUnresolved()` returns literal `true` only after checking the durable
  authority for unresolved count requests in the employee's scope, including
  prior sessions and workstation reloads. Any other result blocks submission.
- `newRequestId()` returns a fresh valid durable request ID.
- `addEntry({requestId,sessionId,outletId,expectedRevision,selection,quantity})`
  records exactly one count entry. `selection` is `{productId,variantId}` and
  quantity is an integer 1–99999. The server independently rechecks employee,
  permission, current exact active product/variant, outlet, open session and
  expected revision; atomically persists entry, actor, request and audit.
- `inspect({requestId,sessionId})` only retrieves the original request's
  authoritative outcome; it must never issue or repeat a write.

A verified result is `{state:'committed',requestId,sessionId,entryId,revision,
readbackVerified:true}` after independent durable readback. A definitive
no-effect rejection is `{state:'rejected',requestId,sessionId,noEffect:true}`.
Anything else is unknown; the UI blocks another request and offers inspection.
A lost session clears browser data, so recovery after reload must be provided
by the durable authority, not memory. Never infer failure or retry a write.

This is the initial entry seam only. Session selection/creation, unresolved
physical items, corrections, imports, reports, finalization and stock
application remain disconnected and must use the existing accepted Test 6
rules and shared services. Do not describe this candidate as operational or
apply stock until those workflows and integration are independently verified.
