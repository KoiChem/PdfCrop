// Run on a fresh app page in a browser. Uses a real PDF to verify crop pixels and output scope.
async () => {
 const p=id=>document.getElementById(id), assert=(x,m)=>{if(!x)throw Error(m)};
 const d=await PDFLib.PDFDocument.create();
 for(let i=0;i<4;i++){const page=d.addPage([595,842]);page.drawRectangle({x:50,y:612,width:300,height:100,color:PDFLib.rgb(1,0,0)});}
 assert(await processFile(new File([await d.save()],'fixture.pdf',{type:'application/pdf'})),'open');
 state.cropBoxes=[{x:50,y:130,w:300,h:100},{x:50,y:130,w:300,h:100},null,{x:50,y:130,w:300,h:100}];saveHistory();
 p('view-pages').click();
 const cards=[...document.querySelectorAll('.page-card')], c=cards[0], canvas=c.querySelector('canvas');
 const wait=async test=>{for(let i=0;i<100;i++){if(test())return;await new Promise(r=>setTimeout(r,35));}throw Error('render timeout')};
 await wait(()=>c.dataset.rendered);
 const top=c.getBoundingClientRect().top;
 c.querySelector('input').click();
 p('thumb-crop').click();await wait(()=>c.dataset.rendered&&cards[2].dataset.rendered);
 assert(canvas.width===960 && canvas.height===320 && canvas.getContext('2d').getImageData(500,150,1,1).data[0]===255 && canvas.getContext('2d').getImageData(500,150,1,1).data[1]===0,'crop pixels');
 assert(!c.querySelector('input').checked&&c.getBoundingClientRect().top===top,'selection and position');
 assert(cards[2].querySelector('.page-frame').textContent==='枠未設定'&&cards[2].querySelector('canvas').height===960,'fallback');
 p('thumb-page').click();await wait(()=>c.dataset.rendered);assert(canvas.height===480&&!c.querySelector('i').hidden,'full page restored');
 p('pages-none').click();await openOutputPreview();assert(p('preview-save-pdf').disabled,'empty disables save');
 p('btn-scope-current').click();await wait(()=>outputPreview.plan);
 assert(outputPreview.plan.frames.length===1 && outputPreview.plan.frames[0].pageNum===1,'current scope');
 p('prefix-input').value='sample';p('prefix-input').dispatchEvent(new Event('input'));
 let saved;window.saveAs=(blob,name)=>saved={blob,name};p('preview-save-pdf').click();await wait(()=>saved);
 assert(saved.name==='sample_p1.pdf','save name');return {passed: 8};
}
