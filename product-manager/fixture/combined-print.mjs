// Test-only consumer, never imported by the standalone fixture.
// Serve only in the manager-approved disposable, isolated loopback checkout.
export async function requestFixturePdf(request,{location=globalThis.location,fetchPdf=globalThis.fetch}={}){
 if(location?.protocol!=='http:'||!['127.0.0.1','localhost','[::1]'].includes(location.hostname))throw Error('Isolated loopback renderer required');
 if(request?.poId!=='SELECTED_PRODUCTS'||request.templateId!=='Avery_5960'||!Array.isArray(request.items)||request.items.some(i=>i.soQty||i.customerName))throw Error('Only standard fictional selected-product labels permitted');
 const response=await fetchPdf('/api/labels/generate',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(request),credentials:'omit',redirect:'error'});
 if(!response.ok||!/^application\/pdf(?:;|$)/i.test(response.headers.get('content-type')||''))throw Error('Avery did not return a PDF');
 const blob=await response.blob();const magic=new TextDecoder().decode(await blob.slice(0,5).arrayBuffer());if(magic!=='%PDF-')throw Error('Invalid PDF response');return blob;
}
// Return a separate user-initiated preview action, avoiding async popup blocking.
export function makePdfPreview(blob,{urls=URL,document=globalThis.document}={}){
 const url=urls.createObjectURL(blob);const link=document.createElement('a');link.href=url;link.target='_blank';link.rel='noopener';link.textContent='Open PDF preview / print';return {link,dispose:()=>urls.revokeObjectURL(url)};
}
