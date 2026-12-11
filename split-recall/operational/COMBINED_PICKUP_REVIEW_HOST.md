# Combined pickup review host

`mountCombinedPickupReview({root,evidence,onPreview})` composes the existing
`createCombinedPickupSelection` feature model in the extension-owned overlay.
Pass a DOM element and the model's exact authorized customer/line evidence;
see the selection model for required fields. Provide only results independently
released through the shared employee session and authorized Core reads. The
component shows incomplete coverage and unknown/ineligible lines, allows exact
per-invoice selection and quantity changes, and calls `onPreview(preview)` or
`onPreview(null)`. It does not grant authority or execute any operation.

Call `destroy()` on overlay close, context change, page navigation or session
withdrawal; it removes the view and invalidates the selection. The host owns
focus trapping, overlay placement, session lifetime and accessible styling.
Do not feed browser route hints or aggregate sale status as verified capacity.

Before adding an execution control, integrate the existing shared writer with a
single server-authorized multi-source intent, current line capacity and source
revision checks, exact destination, financial safeguards, durable idempotency,
per-source readback and inspect-only recovery. Navigate to Register only after
an independently verified appropriate completion. Do not implement sequential
browser splits, automatic retries, inferred credit or payment handling here.
This component is not yet wired into the extension or the live website and has
only simulated DOM tests, not loaded-extension or operational acceptance.
