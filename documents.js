// Retain each original PDF; continuous pages only map to their source document.
function getSourcePageInfo(doc, pageNum) {
    if (doc.sources) {
        const source = doc.sources.find(s => pageNum >= s.start && pageNum <= s.end);
        return { ...source, localPageNum:pageNum-source.start+1 };
    }
    return { name:'', index:0, start:1, end:doc.numPages, localPageNum:pageNum };
}

function syncSourceFileControl() {
    const control=document.getElementById('source-file-control'), select=document.getElementById('source-file-select');
    const sources=state.pdfDoc?.sources || [];
    control.hidden=!sources.length;
    if (!sources.length) return;
    const source=getSourcePageInfo(state.pdfDoc,state.pageNum);
    select.value=String(source.index);
    select.title=`${source.name} · ${source.localPageNum} / ${source.doc.numPages}ページ`;
}

document.getElementById('source-file-select').addEventListener('change',e=>{
    const source=state.pdfDoc?.sources?.[Number(e.target.value)];
    if (!source || loading.style.display==='flex') return;
    state.pageNum=source.start;
    void renderAndUI();
});

document.getElementById('btn-open').addEventListener('click',()=>fileInput.click());

document.getElementById('welcome-open').addEventListener('click', () => fileInput.click());
let documentLoadInProgress=false;
async function processFiles(fileList) {
    const files=Array.from(fileList);
    if (!files.length || documentLoadInProgress || loading.style.display==='flex') return false;
    if (files.length>10) { alert('一度に開けるPDFは10ファイルまでです。'); return false; }
    if (files.some(f=>f.type!=='application/pdf' && !/\.pdf$/i.test(f.name))) {
        alert('PDFファイルを選択してください。'); return false;
    }
    files.sort((a,b)=>a.name.localeCompare(b.name,'ja',{numeric:true,sensitivity:'base'}));
    documentLoadInProgress=true;
    // A file drop can begin even while a modal is open.
    if (copyCheckDialog.open) copyCheckDialog.close('cancel');
    if (copyResultDialog.open) copyResultDialog.close();
    const sources=[], pageInfo=[];
    let currentName='', pendingTask=null, firstCanvas=null, committed=false;
    setAppBusy(true);
    document.getElementById('progress-container').style.display='block';
    const progress=document.getElementById('export-progress');progress.max=files.length;progress.value=0;
    document.getElementById('export-progress-text').textContent=`0 / ${files.length} ファイル`;
    const previewDialog=document.getElementById('output-preview-dialog');
    if (previewDialog.open) previewDialog.close();
    try {
        for (const file of files) {
            currentName=file.name;
            document.querySelector('.loading-text').textContent=`PDF 読み込み中… ${sources.length+1} / ${files.length}`;
            pendingTask=pdfjsLib.getDocument({data:new Uint8Array(await file.arrayBuffer())});
            const doc=await pendingTask.promise;
            pendingTask=null;
            const source={name:file.name,doc,index:sources.length,start:pageInfo.length+1,end:pageInfo.length+doc.numPages};
            sources.push(source);
            if (source.end>100) throw new Error('合計100ページまで開けます。');
            for (let n=1;n<=doc.numPages;n++) {
                const page=await doc.getPage(n), viewport=page.getViewport({scale:1});
                pageInfo.push({width:viewport.width,height:viewport.height,userUnit:page.userUnit});
            }
            progress.value=sources.length;
            document.getElementById('export-progress-text').textContent=`${sources.length} / ${files.length} ファイル`;
        }
        const batch={sources,pageInfo,numPages:pageInfo.length,
            getPage(pageNum) {
                const s=getSourcePageInfo(this,pageNum);
                return s.doc.getPage(s.localPageNum);
            },
            async destroy() { await Promise.all(sources.map(s=>s.doc.destroy())); }
        };
        // Render off screen first: a failed replacement never clears the old workspace.
        const page=await batch.getPage(1), viewport=page.getViewport({scale:1});
        firstCanvas=document.createElement('canvas');firstCanvas.width=viewport.width;firstCanvas.height=viewport.height;
        await page.render({canvasContext:firstCanvas.getContext('2d'),viewport}).promise;
        await stopEditorRender();
        const previous=state.pdfDoc;
        state.pdfDoc=batch;state.numPages=batch.numPages;state.pageNum=1;state.pageScale=1;
        setExportScope('all');
        outputPreview.returnTarget = null;
        state.cropBoxes=new Array(batch.numPages).fill(null);
        state.individualFrames.clear();
        state.isDrawing=state.isDragging=state.isResizing=state.isNudging=state.isPanning=false;
        resetPageTools();
        historyStack=[];historyIndex=-1;saveHistory();
        pageTotal.textContent=batch.numPages;pageInput.value=1;pageInput.max=batch.numPages;
        btnZoomReset.textContent='100%';
        canvas.width=firstCanvas.width;canvas.height=firstCanvas.height;ctx.drawImage(firstCanvas,0,0);
        workspace.style.width=viewport.width+'px';workspace.style.height=viewport.height+'px';
        const select=document.getElementById('source-file-select');select.replaceChildren();
        for (const s of sources) {
            const option=document.createElement('option');option.value=String(s.index);
            option.textContent=`${s.name}（${s.start}–${s.end}）`;select.append(option);
        }
        drawCropBox(1);updateUI();updatePinStyle();
        committed=true;
        paperScroll.scrollTo(0, 0);
        await activateFitWidth();
        if (previous) await previous.destroy().catch(error=>console.warn('Previous PDF cleanup failed',error));
        return true;
    } catch (error) {
        const detail=/100ページ/.test(error.message) ? error.message
            : error.name==='PasswordException' ? 'パスワード付きPDFには対応していません。'
            : 'PDFを読み込めませんでした。';
        alert(`${currentName}\n${detail}\n開いていた文書はそのままです。`);
        return false;
    } finally {
        if (pendingTask) await pendingTask.destroy().catch(()=>{});
        if (!committed) await Promise.all(sources.map(s=>s.doc.destroy().catch(()=>{})));
        if (firstCanvas) { firstCanvas.width=0;firstCanvas.height=0; }
        setAppBusy(false);documentLoadInProgress=false;
    }
}

function frameProjection(doc, source, box, paper, duplex) {
    const parity = getSourcePageInfo(doc, source).localPageNum % 2;
    const sourceScale = getPagePointScaleFromInfo(doc.pageInfo[source - 1], paper);
    return (pageNum) => {
        if (duplex && getSourcePageInfo(doc, pageNum).localPageNum % 2 !== parity) return;
        const info = doc.pageInfo[pageNum - 1];
        const scale = getPagePointScaleFromInfo(info, paper);
        const x = sourceScale.x / scale.x, y = sourceScale.y / scale.y;
        const target = {x: box.x * x, y: box.y * y, w: box.w * x, h: box.h * y};
        return target.x >= -.001 && target.y >= -.001 &&
            target.x + target.w <= info.width + .001 && target.y + target.h <= info.height + .001
            ? target : null;
    };
}

function getPagePointScaleFromInfo(info, paper) {
    return getPagePointScale({userUnit: info.userUnit, getViewport: () => info}, paper);
}

function commitFrameEdit() {
    const page = state.pageNum;
    const box = state.cropBoxes[page - 1];
    const scope = document.getElementById('frame-scope');
    state.individualFrames.delete(page);
    const skipped = [];
    let updated = 0;
    if (!box || scope.value === 'individual') {
        state.individualFrames.add(page);
    } else {
        const project = frameProjection(state.pdfDoc, page, box,
            document.getElementById('source-paper-select').value,
            document.getElementById('page-sides-select').value === 'duplex');
        for (let target = 1; target <= state.numPages; target++) {
            if (target === page || state.individualFrames.has(target)) continue;
            const projected = project(target);
            if (projected === undefined) continue;
            if (projected === null) skipped.push(target);
            else {
                state.cropBoxes[target - 1] = projected;
                updated++;
            }
        }
    }
    const status = [];
    if (updated) status.push(`他の${updated}ページに自動反映済み`);
    if (skipped.length) status.push(`枠が収まらないページ: ${skipped.join('、')}`);
    document.getElementById('frame-copy-status').textContent = status.join(' ／ ');
    saveHistory();
}

const copyResultDialog = document.getElementById('copy-result-dialog');
const copyResultMessage = document.getElementById('copy-result-message');
let copyResultTrigger;
copyResultDialog.addEventListener('close', () => {
    if (documentLoadInProgress || document.querySelector('dialog[open]')) return;
    // A successful empty-only copy may disable its own trigger. Never focus overwrite instead.
    if (copyResultTrigger?.id === 'btn-copy-empty' && copyResultTrigger.disabled) {
        document.getElementById('copy-heading').focus();
    } else copyResultTrigger?.focus();
});

function showCopyResult(message, trigger) {
    copyResultTrigger = trigger;
    copyResultMessage.textContent = message;
    if (!copyResultDialog.open) copyResultDialog.showModal();
}

const copyCheckDialog = document.getElementById('copy-check-dialog');
let copyReviewPending = false;

function copyStateKey() {
    return JSON.stringify([state.pageNum, state.cropBoxes, [...state.individualFrames], [...state.excludedPages],
        document.getElementById('source-paper-select').value, document.getElementById('page-sides-select').value]);
}

// Projection, physical fit and per-file parity must be identical in review and apply.
function planFrameCopy(onlyEmpty) {
    const doc = state.pdfDoc, source = state.pageNum;
    const paper = document.getElementById('source-paper-select').value;
    const duplex = document.getElementById('page-sides-select').value === 'duplex';
    const project = frameProjection(doc, source, state.cropBoxes[source - 1], paper, duplex);
    const added = [], replaced = [], skipped = [];
    let unchanged = 0, alreadySet = 0;
    for (let page = 1; page <= state.numPages; page++) {
        if (page === source) continue;
        const previous = state.cropBoxes[page - 1];
        const box = project(page);
        if (box === undefined) continue;
        if (onlyEmpty && previous) alreadySet++;
        else if (box === null) skipped.push(page);
        else if (previous && Object.keys(box).every(key => Math.abs(box[key] - previous[key]) < 0.001)) unchanged++;
        else if (previous) replaced.push({page, box, individual: state.individualFrames.has(page)});
        else added.push({page, box});
    }
    return {doc, source, duplex, added, replaced, skipped, unchanged, alreadySet, key: copyStateKey()};
}

function askFrameCopy(plan) {
    const {doc, source, duplex, added, replaced, skipped, unchanged} = plan;
    const individual = replaced.filter(change => change.individual).length;
    const excluded = [...added, ...replaced].filter(change => state.excludedPages.has(change.page)).length;
    const face = getSourcePageInfo(doc, source).localPageNum % 2 ? '表面' : '裏面';
    document.getElementById('copy-check-title').textContent =
        source + 'ページの枠を' + (duplex ? '他の' + face : '他のページ') + 'にコピーしますか？';
    document.getElementById('copy-check-summary').textContent =
        '新規 ' + added.length + 'ページ ／ 上書き ' + replaced.length + 'ページ（うち個別設定 ' + individual + 'ページ）' +
        '\n変更なし：同じ枠 ' + unchanged + 'ページ ／ 収まらない ' + skipped.length + 'ページ';
    const notes = [];
    if (individual) notes.push('上書きした枠は「このページだけ」から共通設定に変わります。');
    if (excluded) notes.push('一括出力の対象外 ' + excluded + 'ページも変更します。出力対象は変わりません。');
    const notice = document.getElementById('copy-check-notice');
    notice.textContent = notes.join('\n');
    notice.hidden = !notes.length;
    const list = document.getElementById('copy-check-pages');
    list.replaceChildren();
    document.getElementById('copy-check-details').open = false;
    document.getElementById('copy-only-empty').hidden = !added.length;
    for (const {page, individual} of replaced) {
        const info = getSourcePageInfo(doc, page);
        const button = document.createElement('button');
        button.type = 'button';
        button.dataset.page = page;
        button.toggleAttribute('data-individual', individual);
        const label = [page + 'ページ'];
        if (individual) label.push('個別設定');
        if (state.excludedPages.has(page)) label.push('一括出力の対象外');
        if (doc.sources?.length > 1) label.push(info.name + ' の ' + info.localPageNum + 'ページ');
        button.textContent = label.join(' · ');
        button.onclick = () => copyCheckDialog.close('page:' + page);
        list.append(button);
    }
    copyCheckDialog.returnValue = 'cancel';
    return new Promise(resolve => {
        copyCheckDialog.addEventListener('close', () => resolve(copyCheckDialog.returnValue), {once: true});
        copyCheckDialog.showModal();
    });
}

function applyFrameCopy(plan) {
    const {added, replaced, skipped, unchanged, alreadySet} = plan;
    const updates = [...added, ...replaced];
    for (const {page, box} of updates) {
        state.cropBoxes[page - 1] = box;
        state.individualFrames.delete(page);
    }
    if (updates.length) saveHistory();
    const applied = updates.length + unchanged;
    let result;
    if (applied) {
        result = '対象の' + applied + 'ページに同じ枠が設定されています。';
        result += '\n新規 ' + added.length + 'ページ／置き換え ' + replaced.length + 'ページ／設定済み ' + unchanged + 'ページ';
    } else {
        result = skipped.length ? '枠を設定できるページがありませんでした。'
            : alreadySet ? '未設定のページはありません。' : 'コピー先のページがありません。';
    }
    if (skipped.length) result += '\n枠が用紙に収まらないページ（' + skipped.length + 'ページ）: ' + skipped.join('、');
    return result;
}

async function copyBoxToPages(onlyEmpty = false) {
    if (documentLoadInProgress || copyReviewPending || loading.style.display === 'flex') return;
    const trigger = document.activeElement;
    if (!state.cropBoxes[state.pageNum - 1]) return showCopyResult('現在のページに枠がありません。', trigger);
    let plan;
    try {
        startOutputProgress('枠をコピー中…', state.numPages - 1);
        try {
            await new Promise(requestAnimationFrame);
            plan = planFrameCopy(onlyEmpty);
        } finally {
            setAppBusy(false);
        }
        if (plan.replaced.length) {
            copyReviewPending = true;
            const choice = await askFrameCopy(plan);
            if (documentLoadInProgress || plan.doc !== state.pdfDoc) return;
            if (choice === 'cancel') return trigger?.focus();
            if (plan.key !== copyStateKey()) return showCopyResult('枠や設定が変わったため、コピーしませんでした。', trigger);
            if (choice.startsWith('page:')) {
                state.pageNum = Number(choice.slice(5));
                void renderAndUI();
                pageInput.focus({preventScroll:true});
                return;
            }
            if (choice === 'empty') plan = planFrameCopy(true);
            else if (choice !== 'apply') return;
        }
        showCopyResult(applyFrameCopy(plan), trigger);
    } catch (error) {
        console.error(error);
        showCopyResult('枠をコピーできませんでした。', trigger);
    } finally {
        copyReviewPending = false;
    }
}
