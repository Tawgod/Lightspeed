// The owner's v0.8 toolbar, grid/search/footer and inspector arrangement.
// Existing lookup, exact selection, edit, receipt and layout handlers own the controls.
export function arrangeProductGrid({root, model, top, columns, filters, bulkButton, reviewButton,
  issueLabel, selectVisible, hydrate, refButton, po, poLoad, poMore, poPage, msg,
  makeDialog, btn, put, currentReview, discardReview, connected, lookupDialog, purchaseDialog}) {
  const byId = id => root.querySelector('#' + id);
  const section = root.querySelector('.hc-pm');
  const toolbar = section.querySelector('.toolbar');
  const grid = section.querySelector('.grid-section');
  const search = grid.querySelector('.searchbar');
  const footer = put(grid, 'div');
  footer.className = 'bottom-bar';
  const left = put(toolbar, 'div');
  const right = put(toolbar, 'div');
  left.className = 'toolbar-left';
  right.className = 'toolbar-right';
  const findButton = (parent, text) => [...parent.querySelectorAll('button')].find(b => b.textContent === text);
  const dialogButton = (parent, text, dialog) => btn(parent, text, () => dialog.d.showModal());
  const labelOf = id => byId(id).closest('label');
  const rename = makeDialog('Rename layout');
  const creation = makeDialog('New product');
  const renameSave = byId('alphaRenameLayout');
  rename.body.append(labelOf('alphaLayoutName'), renameSave);
  renameSave.addEventListener('click', () => {
    if (byId('alphaLayoutName').value.trim()) rename.d.close();
  });
  left.append(labelOf('alphaLayout'));
  dialogButton(left, 'Rename', rename);
  btn(left, 'Add layout', model.addLayout);
  const colButton = findButton(top, 'Columns / layouts');
  colButton.textContent = 'Columns';
  left.append(colButton, findButton(top, 'Filters'), findButton(top, 'Custom fields'));
  dialogButton(left, 'Add Items', lookupDialog).disabled = !connected;
  btn(left, 'Purchase Order', purchaseDialog).disabled = !connected;
  const newButton = dialogButton(left, 'New product', creation);
  newButton.disabled = !model.canCreate;
  const createForm = byId('alphaCreateName').closest('details');
  createForm.open = true;
  createForm.querySelector('summary').hidden = true;
  creation.body.append(createForm);

  right.append(bulkButton);
  btn(right, 'Reset widths', model.resetWidths);
  const discard = btn(right, 'Discard drafts', () => {
    if (root.ownerDocument.defaultView.confirm('Discard all staged product changes?')) {
      discardReview();
      model.discardDrafts();
      refresh();
    }
  });
  right.append(reviewButton);

  for (const obsolete of [...search.children]) obsolete.hidden = true;
  const active = labelOf('alphaActiveOnly');
  active.replaceChildren(byId('alphaActiveOnly'), ' Hide inactive');
  const issue = issueLabel.querySelector('input');
  issueLabel.replaceChildren(issue, ' Issues only');
  const selected = labelOf('alphaCheckedOnly');
  selected.replaceChildren(byId('alphaCheckedOnly'), ' Selected only');
  const local = labelOf('alphaFilter');
  local.firstChild.textContent = '';
  local.className = 'search-input';
  const listQuery = byId('alphaFilter');
  listQuery.placeholder = 'Search this editing list…';
  listQuery.setAttribute('aria-label', 'Search this editing list');
  search.append(local, active, issueLabel, selected, byId('alphaCount'));
  filters.body.prepend(labelOf('alphaSort'));
  filters.body.append(hydrate, refButton);
  const clearAll = byId('alphaClear').onclick;
  btn(right, 'Clear List', () => {
    if (!(currentReview() || model.drafts().length) || root.ownerDocument.defaultView.confirm('Clear the list and discard staged changes?')) {
      clearAll(); refresh();
    }
  });
  byId('alphaClear').hidden = true;

  const selectAll = put(footer, 'label');
  const checkbox = put(selectAll, 'input');
  checkbox.type = 'checkbox';
  selectAll.append(' Select visible');
  checkbox.onchange = () => model.selectVisible(checkbox.checked);
  const selection = put(footer, 'span');
  const clearSelection = findButton(top, 'Clear selection');
  footer.append(clearSelection);
  clearSelection.textContent = 'Clear selection';
  const status = byId('alphaStatus');
  footer.append(byId('alphaFilterStatus'), msg, status);
  selectVisible.remove();
  top.remove();
  toolbar.querySelector(':scope > span')?.remove();
  grid.querySelector(':scope > .toolbar')?.remove();
  section.querySelector('.hc-pm-shell-notice')?.remove();

  const inspector = section.querySelector('.panel-content');
  const menu = inspector.querySelector(':scope > select');
  const menuLabel = put(inspector, 'label', 'Edit screen');
  menuLabel.className = 'detail-screen-label';
  menuLabel.append(menu); inspector.prepend(menuLabel);
  const aside = inspector.closest('aside');
  const toggle = btn(right, 'Hide details', () => {
    aside.hidden = !aside.hidden;
    section.classList.toggle('pm-grid-only', aside.hidden);
    toggle.textContent = aside.hidden ? 'Show details' : 'Hide details';
    toggle.setAttribute('aria-expanded', String(!aside.hidden));
  });
  toggle.setAttribute('aria-expanded','true');
  const count = () => (currentReview()?.items ?? []).filter(x => x.state === 'PROPOSED').length + model.drafts().length;
  function refresh() {
    const targets = model.selected(), ids = new Set(targets.map(t => JSON.stringify([t.productId,t.variantId])));
    const visible = model.visible();
    const checked = visible.filter(t => ids.has(JSON.stringify([t.productId,t.variantId]))).length;
    checkbox.disabled = byId('alphaBulkVisible').disabled;
    checkbox.checked = visible.length > 0 && checked === visible.length;
    checkbox.indeterminate = checked > 0 && checked < visible.length;
    selection.textContent = targets.length + ' selected';
    clearSelection.hidden = !targets.length;
    bulkButton.disabled = !connected || !targets.length;
    const n = count();
    reviewButton.textContent = 'Review changes ' + n;
    discard.disabled = !n && !currentReview();
  }
  refresh();
  return refresh;
}
