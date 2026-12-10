// Run on a fresh app page. Checks thumbnail geometry and actual label clipping.
async () => {
 const p=id=>document.getElementById(id), ok=(v,m)=>{if(!v)throw Error(m)};
 const d=await PDFLib.PDFDocument.create();
 for(let i=0;i<4;i++)d.addPage([595,842]);
 ok(await processFile(new File([await d.save()],'fixture.pdf',{type:'application/pdf'})),'open');
 p('source-paper-select').value='pdf';
 state.cropBoxes=[{x:20,y:20,w:90,h:30},{x:20,y:20,w:25,h:75},{x:20,y:20,w:2,h:18},null];
 state.roster=[['01','とても長い氏名の確認用の名前と追加の文字列'],['02','非常に長い氏名'],['03','短い氏名'],['04','枠なし']];
 saveHistory();p('view-pages').click();p('thumb-crop').click();
 const thumbs=[...document.querySelectorAll('.page-thumb')], ratio=e=>{const r=e.getBoundingClientRect();return r.width/r.height;};
 for(const [i,target] of [[0,3],[1,1/3],[2,1/9],[3,.8]])ok(Math.abs(ratio(thumbs[i])-target)<.005,'ratio '+i+' '+ratio(thumbs[i]));
 p('thumb-page').click();ok(thumbs.every(e=>Math.abs(ratio(e)-.8)<.005),'restore ratio');
 p('layout-select').value='tile_a4_landscape';p('print-roster').checked=true;
 await openOutputPreview();const full=outputPreview.plan;
 ok(!p('roster-width-control').hidden&&full.frames[0].labelLines.length>1,'full wraps');
 p('roster-width').value='image';p('roster-width').dispatchEvent(new Event('change'));
 for(let i=0;i<150&&(outputPreview.plan?.rosterWidth!=='image'||p('preview-stage').getAttribute('aria-busy')==='true');i++)await new Promise(r=>setTimeout(r,20));
 const plan=outputPreview.plan;
 ok(plan.frames.every(f=>f.labelWidth===f.drawWidth&&f.labelLines.length===1&&f.labelLines[0]===f.label),'raw label clipped only at image width');
 ok(plan.narrowLabelCount===1&&p('preview-summary').textContent.includes('番号が収まらない枠 1件'),'warning');
 const canvas=document.createElement('canvas');canvas.width=180;canvas.height=20;const c=canvas.getContext('2d');
 const frame=plan.frames[1];paintRosterLabel(c,frame,2,2,0,0);
 const visible=c.getImageData(0,0,50,20).data, outside=c.getImageData(50,0,130,20).data;
 ok(visible.some((v,i)=>i%4===3&&v>0)&&outside.every(v=>v===0),'actual pixels clipped');
 outputPreview.dialog.close();
 let pdf,jpg;window.alert=()=>{};window.saveAs=b=>pdf=b;
 window.showDirectoryPicker=async()=>({getFileHandle:async()=>({createWritable:async()=>({write:async b=>jpg=b,close:async()=>{}})})});
 await exportPDF(plan);await exportJPGs(plan);
 ok((await PDFLib.PDFDocument.load(await pdf.arrayBuffer())).getPageCount()===plan.pageCount&&jpg.size>0,'exports');
 return {ratios:true,clipping:true,pdf:true,jpg:true};
}
