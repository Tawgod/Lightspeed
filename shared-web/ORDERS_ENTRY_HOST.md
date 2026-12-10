# Compact Orders entry host interface

The existing shared Web session emits `hc:tool-session-ready` for `orders`.
Its `detail` may include `orderEntry` only after the host has established
all of the authorized Orders capabilities below. Without it, the existing
save control stays disabled. No second login, credential, or client-side grant
is introduced.

`orderEntry` contains three functions:

- `dispatch({operation,mode,input})`: `operation` is `orderCreate`; modes
  `stage`, `execute`, and `reconcile` use the existing Orders entry contracts
  in `ORDERS_ENTRY_PRODUCTION_HANDOFF.md`. Stage returns the admitted request
  ID, digest and human-readable summary. Execute and reconcile return the
  existing writer's verified or unresolved receipt. Reconcile must inspect
  only; never execute or repeat an uncertain request.
- `newRequestId()`: returns a fresh valid request ID for the existing ledger.
- `assertNoUnresolved()`: asynchronously checks the authoritative durable
  store for the current employee and scope, including requests from previous
  sessions. It returns literal `true` only when a new order may safely be
  staged. A rejection or any other value blocks the review.

All functions must use the existing current shared session, scoped server
authorization, CSRF protection and durable ledger. The browser supplies
customer and product identifiers as selections, not proof; the server must
reverify the exact mappings, current permissions, quantities and revision.
Use the same transaction for the order, audit and receipt. Never infer failure
from an unavailable result or automatically repeat a mutation.

The compact page provides the draft getter and clears it after verified save;
the existing shared invalidation callback clears personal information and
disables the controls. The host must provide an independently authorized
recovery path after logout or reload; an in-memory request ID is insufficient.
Until these ports and the safe notification mode are fully connected, do not
represent the page as ready for actual order testing.
