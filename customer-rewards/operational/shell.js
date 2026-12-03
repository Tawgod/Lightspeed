'use strict';
(function mount(root){
  if(!root)return;
  const tabs=[...root.querySelectorAll("[data-tab]")],panels=[...root.querySelectorAll("[data-panel]")];
  function activate(id){
    if(!panels.some(p=>p.dataset.panel===id))return;
    panels.forEach(p=>{p.hidden=p.dataset.panel!==id});
    tabs.forEach(t=>t.setAttribute("aria-current",t.dataset.tab===id?"page":"false"));
  }
  tabs.forEach(t=>t.addEventListener("click",()=>activate(t.dataset.tab)));
  panels.forEach(p=>{
    const filter=p.querySelector("[data-filter]"),sort=p.querySelector("[data-sort]"),direction=p.querySelector("[data-direction]"),reset=p.querySelector("[data-reset]"),view=p.querySelector("[data-view]");
    if(!filter||!sort||!direction||!reset||!view)return;
    let ascending=true;
    function render(){direction.textContent=ascending?"Ascending":"Descending";view.textContent=[filter.value,sort.value,direction.textContent].join(" · ")}
    filter.addEventListener("change",render);sort.addEventListener("change",render);
    direction.addEventListener("click",()=>{ascending=!ascending;render()});
    reset.addEventListener("click",()=>{filter.selectedIndex=0;sort.selectedIndex=0;ascending=true;render()});
    render();
  });
  activate("customers");
})(document.getElementById('customer-rewards-shell'));
