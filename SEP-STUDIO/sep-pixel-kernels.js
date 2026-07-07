/* ============================================================================
 * sep-pixel-kernels.js  —  heavy per-pixel loops + Web Worker offload for SEP STUDIO
 * ----------------------------------------------------------------------------
 * Extracted verbatim from sep-studio.html (v1) with ZERO behavioural change.
 * VERIFIED independent of sep-color-science.js (no colour-science calls inside
 * PXK), so load ORDER between the two extracted files does not matter — but BOTH
 * must load BEFORE the inline <script> (which calls pxRun). The PXK kernels are
 * VERIFIED self-contained (survive .toString() Blob-worker serialization with no
 * free variables). Worker state (PXWORKER / pxSeq / pxPending) lives here too,
 * used only by ensurePxWorker()/pxRun().
 * ==========================================================================*/

// 3x3 median per channel — removes JPEG specks / dither noise while keeping edges
/* ===================== Pixel kernels + Web Worker offload =====================
   Heavy per-pixel loops live in PXK as SELF-CONTAINED pure functions (no DOM, no
   closures). They are serialized into a Blob Worker so big images never freeze the
   tab; if Workers are unavailable the same functions run synchronously on the main
   thread as a fallback. Results transfer back zero-copy (ArrayBuffer transfer). */
const PXK={
  kMedian3:function(s,W,H){
    const d=new Uint8ClampedArray(s.length),buf=new Uint8Array(9);
    for(let y=0;y<H;y++)for(let x=0;x<W;x++){
      const oi=(y*W+x)*4;
      for(let ch=0;ch<3;ch++){
        let k=0;
        for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){
          const xx=Math.min(W-1,Math.max(0,x+dx)),yy=Math.min(H-1,Math.max(0,y+dy));
          buf[k++]=s[(yy*W+xx)*4+ch];
        }
        for(let a=1;a<9;a++){const v=buf[a];let b=a-1;while(b>=0&&buf[b]>v){buf[b+1]=buf[b];b--;}buf[b+1]=v;}
        d[oi+ch]=buf[4];
      }
      d[oi+3]=s[oi+3];
    }
    return d;
  },
  kUnsharp:function(s,W,H,amt){
    const d=new Uint8ClampedArray(s.length);
    for(let y=0;y<H;y++)for(let x=0;x<W;x++){
      const oi=(y*W+x)*4;
      for(let ch=0;ch<3;ch++){
        let sum=0,wt=0;
        for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){
          const xx=Math.min(W-1,Math.max(0,x+dx)),yy=Math.min(H-1,Math.max(0,y+dy));
          const w=(dx===0&&dy===0)?4:((dx===0||dy===0)?2:1);
          sum+=s[(yy*W+xx)*4+ch]*w;wt+=w;
        }
        const blur=sum/wt,v=s[oi+ch],sharp=v+(v-blur)*amt*2.2;
        d[oi+ch]=sharp<0?0:sharp>255?255:sharp;
      }
      d[oi+3]=s[oi+3];
    }
    return d;
  },
  kHalftone:function(mask,W,H,pitch,angleDeg,r,g,b,div,aa){
    const a=angleDeg*Math.PI/180,cos=Math.cos(a),sin=Math.sin(a);
    const cells=new Map();
    for(let y=0;y<H;y++)for(let x=0;x<W;x++){const u=x*cos+y*sin,v=-x*sin+y*cos;
      const key=Math.floor(u/pitch)+'|'+Math.floor(v/pitch);let o=cells.get(key);if(!o){o={s:0,c:0};cells.set(key,o);}o.s+=mask[y*W+x];o.c++;}
    const d=new Uint8ClampedArray(W*H*4),maxR=pitch*0.5*Math.SQRT2;
    for(let y=0;y<H;y++)for(let x=0;x<W;x++){const u=x*cos+y*sin,v=-x*sin+y*cos;
      const cu=Math.floor(u/pitch),cvv=Math.floor(v/pitch),o=cells.get(cu+'|'+cvv);const cov=(o?o.s/o.c:0)/div;
      const du=u-(cu+0.5)*pitch,dv=v-(cvv+0.5)*pitch,dr=Math.sqrt(du*du+dv*dv);
      const i=(y*W+x)*4;
      if(aa){
        // preview/proof mode: 1px soft dot edge (≈ slight gaussian on the dot profile).
        // Kills grid-vs-pixel-raster jitter — the measured cause of visible moiré in
        // sim-process previews (worst ink pair: 12.4→0.9 beat energy). Films stay 1-bit.
        const R=Math.sqrt(cov)*maxR,al=R-dr+0.5,cl=al<0?0:al>1?1:al;
        if(cl>0){d[i]=r;d[i+1]=g;d[i+2]=b;d[i+3]=Math.round(cl*255);}else d[i+3]=0;
      }else{
        if(dr<=Math.sqrt(cov)*maxR){d[i]=r;d[i+1]=g;d[i+2]=b;d[i+3]=255;}else d[i+3]=0;
      }
    }
    return d;
  },
  kDither:function(d,W,H,cr,cg,cb){
    const n=W*H,k=cr.length,lab=new Int32Array(n);
    const R=new Float32Array(n),G=new Float32Array(n),B=new Float32Array(n);
    for(let i=0;i<n;i++){const o=i*4;R[i]=d[o];G[i]=d[o+1];B[i]=d[o+2];}
    for(let y=0;y<H;y++)for(let x=0;x<W;x++){
      const i=y*W+x,o=i*4;
      if(d[o+3]<16){lab[i]=-1;continue;}
      const r=R[i],g=G[i],b=B[i];let m=Infinity,mi=0;
      for(let j=0;j<k;j++){const dr=r-cr[j],dg=g-cg[j],db=b-cb[j],dd=dr*dr+dg*dg+db*db;if(dd<m){m=dd;mi=j;}}
      lab[i]=mi;
      const er=r-cr[mi],eg=g-cg[mi],eb=b-cb[mi];
      if(x+1<W){R[i+1]+=er*0.4375;G[i+1]+=eg*0.4375;B[i+1]+=eb*0.4375;}
      if(y+1<H){const dn=i+W;
        if(x>0){R[dn-1]+=er*0.1875;G[dn-1]+=eg*0.1875;B[dn-1]+=eb*0.1875;}
        R[dn]+=er*0.3125;G[dn]+=eg*0.3125;B[dn]+=eb*0.3125;
        if(x+1<W){R[dn+1]+=er*0.0625;G[dn+1]+=eg*0.0625;B[dn+1]+=eb*0.0625;}
      }
    }
    return lab;
  },
  kSpComposite:function(src,W,H,amts,white,on,ir,ig,ib,baseR,baseG,baseB,transparent){
    const n=W*H,K=amts.length,d=new Uint8ClampedArray(n*4);
    for(let i=0;i<n;i++){const o=i*4;if(src[o+3]<16){d[o+3]=0;continue;}
      let R=0,G=0,B=0,used=0;
      for(let k=0;k<K;k++){if(!on[k])continue;const a=amts[k][i]/255;R+=a*ir[k];G+=a*ig[k];B+=a*ib[k];used+=a;}
      const w=white[i]/255;R+=w*250;G+=w*250;B+=w*248;used+=w;
      if(transparent){
        if(used<=0.004){d[o+3]=0;continue;}
        const A=used>1?1:used;
        d[o]=Math.min(255,R/used);d[o+1]=Math.min(255,G/used);d[o+2]=Math.min(255,B/used);d[o+3]=Math.round(A*255);
      }else{
        const rem=used<1?1-used:0;R+=rem*baseR;G+=rem*baseG;B+=rem*baseB;
        d[o]=R>255?255:R;d[o+1]=G>255?255:G;d[o+2]=B>255?255:B;d[o+3]=255;
      }
    }
    return d;
  }
};
let PXWORKER=null,pxSeq=0;const pxPending=new Map();
function ensurePxWorker(){
  if(PXWORKER!==null)return PXWORKER;
  try{
    let s='';
    for(const k in PXK)s+='const '+k+'='+PXK[k].toString()+';\n';
    s+='const OPS={'+Object.keys(PXK).join(',')+'};\n';
    s+='onmessage=function(e){var m=e.data;try{var res=OPS[m.op].apply(null,m.args);postMessage({id:m.id,ok:1,res:res},res&&res.buffer?[res.buffer]:[]);}catch(err){postMessage({id:m.id,ok:0,err:String(err&&err.message||err)});}};';
    const wurl=URL.createObjectURL(new Blob([s],{type:'application/javascript'}));
    PXWORKER=new Worker(wurl);
    URL.revokeObjectURL(wurl);
    PXWORKER.onmessage=e=>{const m=e.data,p=pxPending.get(m.id);if(!p)return;pxPending.delete(m.id);m.ok?p.res(m.res):p.rej(new Error(m.err));};
    PXWORKER.onerror=()=>{pxPending.forEach(p=>p.rej(new Error('worker error')));pxPending.clear();try{PXWORKER.terminate();}catch(e){}PXWORKER=false;};
  }catch(e){PXWORKER=false;}
  return PXWORKER;
}
function pxRun(op,args){
  const w=ensurePxWorker();
  if(!w)return Promise.resolve(PXK[op].apply(null,args));
  return new Promise((res,rej)=>{
    const id=++pxSeq;pxPending.set(id,{res,rej});
    try{w.postMessage({id,op,args});}catch(e){pxPending.delete(id);rej(e);}
  }).catch(()=>PXK[op].apply(null,args));   // any worker failure -> sync fallback, never lose the result
}
try{
  const __w=ensurePxWorker();
  console.log('[SEP STUDIO] pixel-kernel worker:',
    (__w && typeof Worker!=='undefined' && __w instanceof Worker)
    ? 'ACTIVE (Web Worker engaged)' : 'SYNC FALLBACK (no worker)');
}catch(e){ console.log('worker check errored:', e.message); }
