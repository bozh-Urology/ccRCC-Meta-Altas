const state={genes:[],geneMap:new Map(),datasets:[],currentGene:null,currentRecord:null,currentDataset:null};
const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)];
const esc=v=>String(v??"").replace(/[&<>'"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;","'":"&#39;",'"':"&quot;"}[c]));
const finite=v=>v!==null&&v!==""&&Number.isFinite(Number(v));
const fmt=(v,d=3)=>finite(v)?Number(v).toLocaleString(undefined,{maximumFractionDigits:d}):"NA";
const sci=v=>finite(v)?(Number(v)<.001?Number(v).toExponential(2):Number(v).toPrecision(3)):"NA";
const pill=v=>`<span class="pill ${String(v||"NA").toLowerCase()}">${esc(v||"Not measured")}</span>`;

async function init(){
  const [idx,ds]=await Promise.all([fetch("data/gene-index.json").then(r=>r.json()),fetch("data/datasets.json").then(r=>r.json())]);
  state.genes=idx.genes; state.datasets=ds; idx.genes.forEach(g=>state.geneMap.set(g.symbol.toUpperCase(),g));
  renderDownloads(); bindSearch();
  const params=new URLSearchParams(location.search); const requested=params.get("gene");
  openGene(requested||"CA9");
}

function bindSearch(){
  const input=$("#gene-search"), box=$("#suggestions");
  const show=()=>{const q=input.value.trim().toUpperCase();if(!q){box.hidden=true;return}const hits=state.genes.filter(g=>g.symbol.toUpperCase().startsWith(q)).slice(0,9);box.innerHTML=hits.map(g=>`<button type="button" data-hit="${esc(g.symbol)}"><span>${esc(g.symbol)}</span><small>${g.support||0} supporting GSEs</small></button>`).join("");box.hidden=!hits.length;box.querySelectorAll("button").forEach(b=>b.onclick=()=>{input.value=b.dataset.hit;box.hidden=true;openGene(b.dataset.hit)});};
  input.addEventListener("input",show); input.addEventListener("focus",show); document.addEventListener("click",e=>{if(!e.target.closest(".search-shell"))box.hidden=true});
  $("#hero-search").addEventListener("submit",e=>{e.preventDefault();box.hidden=true;openGene(input.value)});
  $$('[data-gene]').forEach(b=>b.onclick=()=>{input.value=b.dataset.gene;openGene(b.dataset.gene)});
  $("#detail-filter").addEventListener("change",renderGeneTable);
}

async function openGene(raw){
  const key=raw.trim().toUpperCase(), item=state.geneMap.get(key);
  if(!item){$("#gene-title").textContent=`No official HGNC Symbol found for “${raw.trim()}”`;$("#empty-gene").hidden=false;$("#gene-content").hidden=true;return}
  $("#gene-search").value=item.symbol; const shard=await fetch(`data/shards/${item.shard}.json`).then(r=>r.json());
  const record=shard[item.symbol]; state.currentGene=item;state.currentRecord=record;$("#empty-gene").hidden=true;$("#gene-content").hidden=false;
  history.replaceState(null,"",`${location.pathname}?gene=${encodeURIComponent(item.symbol)}#explorer`);
  renderGeneHeader(item,record);renderGeneTable();requestAnimationFrame(()=>drawForest(record));document.title=`${item.symbol} · ccRCC Meta Altas`;location.hash="explorer";
}

function renderGeneHeader(item,record){
  const m=record.meta||{};$("#gene-title").textContent=item.symbol;
  $("#gene-badges").innerHTML=`<span class="badge badge-support">${item.support||0} supporting GSEs</span><span class="badge badge-up">${item.upSupport||0} UP</span><span class="badge red badge-down">${item.downSupport||0} DOWN</span><span class="badge neutral badge-meta">k = ${item.k||0} meta studies</span>`;
  const ci=finite(m.CI_Lower)?`${fmt(m.CI_Lower)} to ${fmt(m.CI_Upper)}`:"NA";
  const metrics=[["Meta Hedges’ g",fmt(m.Meta_Hedges_g),m.Meta_Direction||""],["95% CI",ci,"random effects"],["Meta P",sci(m.Meta_P),"unadjusted"],["I²",finite(m.I2_Percent)?`${fmt(m.I2_Percent,1)}%`:"NA","heterogeneity"],["Direction consistency",finite(m.Direction_Consistency)?`${fmt(Number(m.Direction_Consistency)*100,1)}%`:"NA","effect signs"]];
  $("#meta-cards").innerHTML=metrics.map(x=>`<div class="metric"><small>${x[0]}</small><strong>${x[1]}</strong><em>${esc(x[2])}</em></div>`).join("");
}

function renderGeneTable(){
  if(!state.currentRecord)return;const filter=$("#detail-filter").value, lookup=new Map((state.currentRecord.datasets||[]).map(d=>[d.dataset,d]));
  let rows=state.datasets.map(ds=>({ds,d:lookup.get(ds.Dataset)}));
  if(filter==="sig")rows=rows.filter(x=>x.d?.significant==="SIG");if(filter==="measured")rows=rows.filter(x=>x.d);
  $("#gene-table tbody").innerHTML=rows.map(({ds,d})=>{
    if(!d)return`<tr><td class="cell-dataset"><strong>${esc(ds.Dataset)}</strong><br><small>${esc(ds.Platform||"")}</small></td><td>${pill("NA")}</td><td class="cell-missing" colspan="7">Not measured / not mapped on this platform</td><td class="cell-download"><a href="${esc(ds.Result_File)}" download>CSV</a></td></tr>`;
    const ci=finite(d.hedgesLower)?`${fmt(d.hedgesLower)} to ${fmt(d.hedgesUpper)}`:"NA";
    return`<tr><td class="cell-dataset"><strong>${esc(d.dataset)}</strong><br><small>${esc(d.platform||"")}</small></td><td>${pill(d.direction)}</td><td class="cell-numeric">${fmt(d.logFC)}</td><td class="cell-numeric">${sci(d.pValue)}</td><td class="cell-numeric">${sci(d.fdr)}</td><td class="cell-numeric cell-effect">${fmt(d.hedgesG)}</td><td class="cell-numeric">${ci}</td><td class="cell-numeric">${d.nCase||"NA"} / ${d.nControl||"NA"}</td><td class="cell-format" title="${esc(ds.Effect_Scale)}">${esc(ds.Input_Data_Format)}</td><td class="cell-download"><a href="${esc(ds.Result_File)}" download>CSV</a></td></tr>`;
  }).join("");
}

function setupCanvas(canvas,height){const ratio=devicePixelRatio||1,w=Math.max(320,canvas.parentElement.clientWidth-2);canvas.style.width=`${w}px`;canvas.style.height=`${height}px`;canvas.width=w*ratio;canvas.height=height*ratio;const ctx=canvas.getContext("2d");ctx.scale(ratio,ratio);ctx.font="12px system-ui";return{ctx,w,h:height}}
function drawForest(record){
  const vals=(record.datasets||[]).filter(d=>finite(d.hedgesG)&&finite(d.hedgesLower)&&finite(d.hedgesUpper)).sort((a,b)=>Number(b.hedgesG)-Number(a.hedgesG));const m=record.meta||{};if(finite(m.Meta_Hedges_g))vals.push({dataset:"META (random effects)",hedgesG:m.Meta_Hedges_g,hedgesLower:m.CI_Lower,hedgesUpper:m.CI_Upper,meta:true});
  const {ctx,w,h}=setupCanvas($("#forest-canvas"),Math.max(360,80+vals.length*25)),left=Math.min(190,w*.34),right=30,top=38,bottom=35,plotW=w-left-right;
  ctx.clearRect(0,0,w,h);if(!vals.length){ctx.fillStyle="#687181";ctx.fillText("No estimable Hedges’ g values.",20,40);return}const all=vals.flatMap(d=>[Number(d.hedgesLower),Number(d.hedgesUpper)]).filter(Number.isFinite),lim=Math.max(1,Math.min(8,Math.ceil(Math.max(...all.map(Math.abs))*1.1))),x=v=>left+(v+lim)/(2*lim)*plotW;
  ctx.strokeStyle="#CBD2DD";ctx.lineWidth=1;ctx.beginPath();ctx.moveTo(x(0),top-12);ctx.lineTo(x(0),h-bottom);ctx.stroke();ctx.fillStyle="#687181";ctx.textAlign="center";[-lim,-lim/2,0,lim/2,lim].forEach(t=>{ctx.fillText(fmt(t,1),x(t),h-10)});
  vals.forEach((d,i)=>{const y=top+i*25;ctx.textAlign="left";ctx.fillStyle=d.meta?"#253659":"#515B6B";ctx.font=d.meta?"700 12px system-ui":"12px system-ui";ctx.fillText(d.dataset.slice(0,27),8,y+4);ctx.strokeStyle=d.meta?"#253659":"#8793A6";ctx.lineWidth=d.meta?2:1.25;ctx.beginPath();ctx.moveTo(x(Math.max(-lim,d.hedgesLower)),y);ctx.lineTo(x(Math.min(lim,d.hedgesUpper)),y);ctx.stroke();ctx.fillStyle=d.meta?"#253659":Number(d.hedgesG)>=0?"#315BE8":"#C65C41";ctx.beginPath();ctx.arc(x(Math.max(-lim,Math.min(lim,d.hedgesG))),y,d.meta?5:3.75,0,Math.PI*2);ctx.fill()});
}

function renderDownloads(){
  $("#download-table tbody").innerHTML=state.datasets.map(d=>`<tr><td class="cell-dataset"><strong>${esc(d.Dataset)}</strong></td><td>${esc(d.GSE)}</td><td>${esc(d.Platform||"")}</td><td class="cell-numeric">${d.n_ccRCC} / ${d.n_Control}</td><td class="cell-numeric">${Number(d.Genes_Tested).toLocaleString()}</td><td class="cell-numeric">${d.UP} / ${d.DOWN}</td><td class="cell-download"><a href="${esc(d.Result_File)}" download>Download CSV</a></td></tr>`).join("");
}

window.addEventListener("resize",()=>{if(state.currentRecord)drawForest(state.currentRecord)});
init().catch(err=>{console.error(err);$("#empty-gene").innerHTML="<p>The portal data could not be loaded. Serve this folder through a local or GitHub Pages web server rather than opening index.html directly.</p>"});
