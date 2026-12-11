const outputPreview = {
    dialog:document.getElementById('output-preview-dialog'),
    canvas:document.getElementById('preview-canvas'),
    stage:document.getElementById('preview-stage'),
    status:document.getElementById('preview-status'),
    select:document.getElementById('preview-layout-select'),
    plan:null, pageIndex:0, revision:0, task:null, error:false, cache:new Map()
};

const previewOverview = document.getElementById('preview-overview');
const previewOverviewToggle = document.getElementById('preview-overview-toggle');
let overviewObserver;
let overviewPlan;
let overviewVisible = false;
let sourceFrame;

function setOutputOverview(visible) {
    overviewVisible = visible;
    previewOverview.hidden = !visible;
    outputPreview.stage.hidden = visible;
    previewOverviewToggle.setAttribute('aria-pressed', String(visible));
    if (visible) {
        sourceFrame = null;
        previewSourceChoice.hidden = true;
        updateSourceEdit();
        buildOutputOverview(outputPreview.plan);
    }
}

function buildOutputOverview(plan) {
    if (overviewPlan === plan) return;
    overviewObserver?.disconnect();
    overviewPlan = plan;
    previewOverview.replaceChildren();
    if (!plan) return;
    overviewObserver = new IntersectionObserver(entries => {
        for (const entry of entries) {
            if (!entry.isIntersecting) continue;
            overviewObserver.unobserve(entry.target);
            void drawOverviewPage(plan, entry.target);
        }
    }, {root: previewOverview});
    for (let index = 0; index < plan.pageCount; index++) {
        const button = document.createElement('button');
        const canvas = document.createElement('canvas');
        const scale = 230 / Math.max(...plan.pageSize);
        canvas.width = Math.max(1, Math.round(plan.pageSize[0] * scale));
        canvas.height = Math.max(1, Math.round(plan.pageSize[1] * scale));
        canvas.setAttribute('aria-hidden', 'true');
        button.dataset.outputPage = index;
        button.append(canvas, `出力ページ ${index + 1}`);
        button.onclick = () => {
            setOutputOverview(false);
            void showOutputPreviewPage(index);
        };
        previewOverview.append(button);
        overviewObserver.observe(button);
    }
}

async function drawOverviewPage(plan, button) {
    const canvas = button.querySelector('canvas');
    const context = canvas.getContext('2d');
    const sx = canvas.width / plan.pageSize[0], sy = canvas.height / plan.pageSize[1];
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    try {
        for (const frame of outputPageFrames(plan, Number(button.dataset.outputPage))) {
            if (overviewPlan !== plan) return;
            const image = await renderCropCanvas(plan.pdfDoc, frame, Math.max(sx, sy));
            if (overviewPlan === plan) {
                context.drawImage(image, frame.x * sx, frame.y * sy, frame.drawWidth * sx, frame.drawHeight * sy);
                paintRosterLabel(context, frame, sx, sy);
            }
            image.width = 0;
            image.height = 0;
        }
    } catch (error) {
        if (overviewPlan === plan) button.append('（画像を表示できません）');
    }
}

const previewSourceSelect = document.getElementById('preview-source-select');
const previewSourceChoice = document.getElementById('preview-source-choice');
previewSourceSelect.onchange = () => {
    sourceFrame = outputPageFrames(outputPreview.plan, outputPreview.pageIndex)
        .find(frame => frame.pageNum === Number(previewSourceSelect.value));
    updateSourceEdit();
};

function updateSourceEdit() {
    const button = document.getElementById('preview-edit-source');
    button.hidden = !sourceFrame;
    if (sourceFrame && !previewSourceChoice.hidden) previewSourceSelect.value = String(sourceFrame.pageNum);
    if (sourceFrame) button.textContent = `元の${sourceFrame.pageNum}ページを編集`;
}

previewOverviewToggle.onclick = () => {
    setOutputOverview(!overviewVisible);
    if (!overviewVisible) void showOutputPreviewPage(outputPreview.pageIndex);
};
outputPreview.canvas.onclick = event => {
    const plan = outputPreview.plan;
    if (!plan) return;
    const rect = outputPreview.canvas.getBoundingClientRect();
    const x = (event.clientX - rect.left) * plan.pageSize[0] / rect.width;
    const y = (event.clientY - rect.top) * plan.pageSize[1] / rect.height;
    sourceFrame = outputPageFrames(plan, outputPreview.pageIndex).find(frame =>
        x >= frame.x && x <= frame.x + frame.drawWidth && y >= frame.y && y <= frame.y + frame.drawHeight);
    updateSourceEdit();
};
document.getElementById('preview-edit-source').onclick = () => {
    if (!sourceFrame) return;
    state.pageNum = sourceFrame.pageNum;
    outputPreview.dialog.close();
    setPageView(false);
    void renderAndUI();
};

function stopOutputPreviewRender() {
    outputPreview.revision++;
    if (outputPreview.task) outputPreview.task.cancel();
    outputPreview.task=null;
}

function clearOutputPreviewCache() {
    for (const canvas of outputPreview.cache.values()) { canvas.width=0; canvas.height=0; }
    outputPreview.cache.clear();
}

function updateOutputPreviewControls() {
    const p=outputPreview, plan=p.plan;
    document.getElementById('preview-prev').disabled=!plan || p.pageIndex===0;
    document.getElementById('preview-next').disabled=!plan || p.pageIndex>=plan.pageCount-1;
    document.getElementById('preview-pagination').textContent=plan ? `${p.pageIndex+1} / ${plan.pageCount}` : '0 / 0';
    document.getElementById('preview-save-pdf').disabled=!plan || p.error || Boolean(plan?.rosterWarning);
    const missing = document.getElementById('preview-unframed');
    missing.hidden = !plan?.unframed;
    missing.textContent = plan?.unframed ? `枠未設定の${plan.unframed}ページは保存されません。` : '';
    document.getElementById('preview-filenames').textContent =
        plan ? `${outputFilename(plan, 'pdf')} ／ ${outputFilename(plan, 'jpg')}` : '';
    document.getElementById('preview-jpg-unavailable').hidden = Boolean(window.showDirectoryPicker);
    document.getElementById('preview-save-jpg').disabled=!plan || p.error || Boolean(plan?.rosterWarning) || !window.showDirectoryPicker;
}

async function openOutputPreview(workspaceView = false) {
    if (!state.pdfDoc) return;
    const p=outputPreview;
    stopOutputPreviewRender(); clearOutputPreviewCache();
    p.plan=null; p.pageIndex=0; p.error=false;
    p.select.value=document.getElementById('layout-select').value;
    p.dialog.toggleAttribute('data-workspace', workspaceView);
    const nav = document.getElementById('preview-navigation');
    nav.hidden = !workspaceView;
    document.getElementById('preview-title').hidden = workspaceView;
    p.dialog.setAttribute('aria-labelledby', workspaceView ? 'preview-current-tab' : 'preview-title');
    p.dialog.showModal();
    return refreshOutputPreview();
}

async function refreshOutputPreview() {
    const p=outputPreview;
    stopOutputPreviewRender();
    const revision=p.revision;
    const roster = document.getElementById('preview-roster');
    roster.checked = document.getElementById('print-roster').checked;
    document.getElementById('preview-roster-control').hidden = p.select.value === 'single' || !state.roster?.length;
    document.getElementById('roster-width-control').hidden =
        p.select.value === 'single' || !state.roster?.length || !roster.checked;
    p.error=false; p.stage.setAttribute('aria-busy','true'); p.status.textContent='配置を計算中…';
    p.plan=null; buildOutputOverview(null); updateOutputPreviewControls();
    try {
        const settings=captureOutputSettings();
        if (!settings.frames.length) {
            p.canvas.width=0; p.canvas.height=0;
            p.stage.setAttribute('aria-busy','false');
            document.getElementById('preview-summary').textContent='';
            p.status.textContent='出力できる切り出し枠がありません。';
            return;
        }
        const plan=await buildOutputPlan(settings);
        if (revision!==p.revision || !p.dialog.open) return;
        plan.prefix=prefixInput.value || 'crop';
        p.plan=plan; updateOutputPreviewControls(); p.pageIndex=Math.min(p.pageIndex,plan.pageCount-1);
        const scale=plan.scale===1 ? '原寸100%' : `縮小${(plan.scale*100).toFixed(1)}%`;
        const warning = plan.narrowLabelCount ? ` · 番号が収まらない枠 ${plan.narrowLabelCount}件` : '';
        document.getElementById('preview-summary').textContent=`全${plan.frames.length}枠 → ${plan.pageCount}ページ · ${scale}${warning}`;
        if (overviewVisible) buildOutputOverview(plan);
        await showOutputPreviewPage(p.pageIndex);
    } catch (error) {
        if (revision!==p.revision || !p.dialog.open) return;
        failOutputPreview(error);
    }
}

function failOutputPreview(error) {
    console.error(error);
    const p=outputPreview;
    p.error=true; p.stage.setAttribute('aria-busy','false');
    p.status.textContent='プレビューを表示できません。閉じて開き直してください。';
    updateOutputPreviewControls();
}

async function showOutputPreviewPage(index) {
    const p=outputPreview, plan=p.plan;
    if (!plan || !p.dialog.open) return;
    stopOutputPreviewRender();
    const revision=p.revision;
    const current=()=>revision===p.revision && p.dialog.open;
    p.pageIndex=Math.max(0,Math.min(index,plan.pageCount-1));
    const visibleFrames = outputPageFrames(plan, p.pageIndex);
    previewSourceChoice.hidden = overviewVisible || visibleFrames.length < 2;
    previewSourceSelect.replaceChildren();
    if (!previewSourceChoice.hidden) {
        previewSourceSelect.append(new Option('選択する', ''));
        for (const frame of visibleFrames) previewSourceSelect.append(new Option(`${frame.pageNum}ページ`, frame.pageNum));
    }
    sourceFrame = !overviewVisible && visibleFrames.length === 1 ? visibleFrames[0] : null;
    updateSourceEdit();
    p.error=false; updateOutputPreviewControls();
    const scale=800/Math.max(...plan.pageSize);
    p.canvas.width=Math.max(1,Math.round(plan.pageSize[0]*scale));
    p.canvas.height=Math.max(1,Math.round(plan.pageSize[1]*scale));
    const context=p.canvas.getContext('2d'), sx=p.canvas.width/plan.pageSize[0], sy=p.canvas.height/plan.pageSize[1];
    context.fillStyle='#fff'; context.fillRect(0,0,p.canvas.width,p.canvas.height);
    const frames=outputPageFrames(plan,p.pageIndex);
    context.strokeStyle='#d1d5db';
    for (const f of frames) context.strokeRect(f.x*sx+.5,f.y*sy+.5,f.drawWidth*sx-1,f.drawHeight*sy-1);
    p.stage.setAttribute('aria-busy','true'); p.status.textContent='画像を表示中…';
    // Paint page geometry before starting raster work, so controls stay responsive.
    await new Promise(requestAnimationFrame);
    try {
        for (const frame of frames) {
            if (!current()) return;
            const key=JSON.stringify([frame.pageNum,frame.box,frame.width,frame.height]);
            let image=p.cache.get(key);
            if (!image) {
                let task;
                image=await renderCropCanvas(plan.pdfDoc,frame,Math.min(1,800/Math.max(frame.width,frame.height)),t=>{
                    task=t;
                    if (current()) p.task=t; else t.cancel();
                });
                if (p.task===task) p.task=null;
                if (!current()) { image.width=0; image.height=0; return; }
                p.cache.set(key,image);
                if (p.cache.size>32) {
                    const first=p.cache.keys().next().value, old=p.cache.get(first);
                    old.width=0; old.height=0; p.cache.delete(first);
                }
            }
            context.drawImage(image,frame.x*sx,frame.y*sy,frame.drawWidth*sx,frame.drawHeight*sy);
            paintRosterLabel(context, frame, sx, sy);
        }
        if (current()) {
            p.stage.setAttribute('aria-busy','false'); p.status.textContent='';
            updateOutputPreviewControls();
        }
    } catch (error) {
        if (current() && error.name!=='RenderingCancelledException') failOutputPreview(error);
    }
}

document.getElementById('btn-preview').addEventListener('click',()=>{ setOutputOverview(true); void openOutputPreview(true); });
for (const [id, list] of [['preview-to-editor', false], ['preview-to-pages', true]]) {
    document.getElementById(id).onclick = () => {
        outputPreview.dialog.close();
        setPageView(list);
        if (!list) void renderAndUI();
    };
}
document.getElementById('preview-close').addEventListener('click',()=>outputPreview.dialog.close());
document.getElementById('preview-prev').addEventListener('click',()=>{ void showOutputPreviewPage(outputPreview.pageIndex-1); });
document.getElementById('preview-next').addEventListener('click',()=>{ void showOutputPreviewPage(outputPreview.pageIndex+1); });
document.getElementById('roster-width').addEventListener('change', () => { void refreshOutputPreview(); });
document.getElementById('preview-roster').addEventListener('change', event => {
    document.getElementById('print-roster').checked = event.target.checked;
    syncPageTools();
    void refreshOutputPreview();
});
for (const id of ['btn-scope-all', 'btn-scope-current']) {
    document.getElementById(id).addEventListener('click', () => {
        if (outputPreview.dialog.open) void refreshOutputPreview();
    });
}
prefixInput.addEventListener('input', () => {
    if (outputPreview.plan) outputPreview.plan.prefix=prefixInput.value || 'crop';
    updateOutputPreviewControls();
});
outputPreview.select.addEventListener('change',()=>{
    document.getElementById('layout-select').value=outputPreview.select.value;
    syncPageTools();
    void refreshOutputPreview();
});
outputPreview.dialog.addEventListener('close',()=>{
    stopOutputPreviewRender(); clearOutputPreviewCache();
    buildOutputOverview(null);
    setOutputOverview(false);
    outputPreview.plan=null; outputPreview.canvas.width=0; outputPreview.canvas.height=0;
    document.getElementById('btn-preview').focus();
});
for (const [id,save] of [['preview-save-pdf',exportPDF],['preview-save-jpg',exportJPGs]]) {
    document.getElementById(id).addEventListener('click',()=>{
        const plan=outputPreview.plan;
        if (!plan || outputPreview.error || plan.rosterWarning) return;
        if (plan.unframed && !window.confirm(`枠未設定の${plan.unframed}ページを除いて保存しますか？`)) return;
        outputPreview.dialog.close();
        void save(plan);
    });
}
