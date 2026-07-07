/* ============================================================================
 * sep-color-science.js  —  pure colour-science + clustering for SEP STUDIO
 * ----------------------------------------------------------------------------
 * Extracted verbatim from sep-studio.html (v1) with ZERO behavioural change.
 * All functions here are DOM/state-free pure math, EXCEPT the shared cluster-
 * diagnostics counters (sepDebugLog/Active/TotalN) which are declared here
 * because this file loads FIRST — so both these functions and the inline
 * script (which also read/write them) see one shared, already-initialised set.
 * Load order: <script src="sep-color-science.js"> BEFORE the inline <script>.
 * ==========================================================================*/

/* shared cluster-diagnostics counters (also read/written by the inline script) */
let sepDebugLog=[], sepDebugTotalN=0, sepDebugActive=false;

function mulberry32(a){return function(){a|=0;a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;};}

function s2l(c){c/=255;return c<=0.04045?c/12.92:Math.pow((c+0.055)/1.055,2.4);}

function srgb2oklab(r,g,b){
  const R=s2l(r),G=s2l(g),B=s2l(b);
  const l=0.4122214708*R+0.5363325363*G+0.0514459929*B;
  const m=0.2119034982*R+0.6806995451*G+0.1073969566*B;
  const s=0.0883024619*R+0.2817188376*G+0.6299787005*B;
  const l3=Math.cbrt(l),m3=Math.cbrt(m),s3=Math.cbrt(s);
  return [0.2104542553*l3+0.7936177850*m3-0.0040720468*s3,
          1.9779984951*l3-2.4285922050*m3+0.4505937099*s3,
          0.0259040371*l3+0.7827717662*m3-0.8086757660*s3];
}

function rgb2lab(r,g,b){
  const R=s2l(r),G=s2l(g),B=s2l(b);
  let X=(0.4124564*R+0.3575761*G+0.1804375*B)/0.95047;
  let Y=(0.2126729*R+0.7151522*G+0.0721750*B);
  let Z=(0.0193339*R+0.1191920*G+0.9503041*B)/1.08883;
  const f=t=>t>0.008856?Math.cbrt(t):(7.787*t+16/116);
  X=f(X);Y=f(Y);Z=f(Z);
  return [116*Y-16,500*(X-Y),200*(Y-Z)];
}

function ciede2000(L1,a1,b1,L2,a2,b2){
  const rad=Math.PI/180,deg=180/Math.PI;
  const C1=Math.hypot(a1,b1),C2=Math.hypot(a2,b2),Cb=(C1+C2)/2;
  const G=0.5*(1-Math.sqrt(Math.pow(Cb,7)/(Math.pow(Cb,7)+Math.pow(25,7))));
  const ap1=(1+G)*a1,ap2=(1+G)*a2;
  const Cp1=Math.hypot(ap1,b1),Cp2=Math.hypot(ap2,b2);
  let hp1=Math.atan2(b1,ap1)*deg;if(hp1<0)hp1+=360;
  let hp2=Math.atan2(b2,ap2)*deg;if(hp2<0)hp2+=360;
  const dL=L2-L1,dC=Cp2-Cp1;
  let dh=hp2-hp1;
  if(Cp1*Cp2===0)dh=0;else if(dh>180)dh-=360;else if(dh<-180)dh+=360;
  const dH=2*Math.sqrt(Cp1*Cp2)*Math.sin(dh/2*rad);
  const Lb=(L1+L2)/2,Cpb=(Cp1+Cp2)/2;
  let hb;
  if(Cp1*Cp2===0)hb=hp1+hp2;
  else{hb=(hp1+hp2)/2;if(Math.abs(hp1-hp2)>180){hb+= (hp1+hp2<360)?180:-180;}}
  const T=1-0.17*Math.cos((hb-30)*rad)+0.24*Math.cos(2*hb*rad)+0.32*Math.cos((3*hb+6)*rad)-0.20*Math.cos((4*hb-63)*rad);
  const dTheta=30*Math.exp(-Math.pow((hb-275)/25,2));
  const Rc=2*Math.sqrt(Math.pow(Cpb,7)/(Math.pow(Cpb,7)+Math.pow(25,7)));
  const Sl=1+0.015*Math.pow(Lb-50,2)/Math.sqrt(20+Math.pow(Lb-50,2));
  const Sc=1+0.045*Cpb,Sh=1+0.015*Cpb*T;
  const Rt=-Math.sin(2*dTheta*rad)*Rc;
  return Math.sqrt(Math.pow(dL/Sl,2)+Math.pow(dC/Sc,2)+Math.pow(dH/Sh,2)+Rt*(dC/Sc)*(dH/Sh));
}

function samplePixelsD(img,maxN,seed){
  const{data,width:w,height:h}=img,rng=mulberry32(seed||1234);
  const out=[];const step=Math.max(1,Math.sqrt(w*h/maxN));
  for(let y=0;y<h;y+=step)for(let x=0;x<w;x+=step){
    const xx=Math.min(w-1,(x+rng()*step)|0),yy=Math.min(h-1,(y+rng()*step)|0);
    const o=(yy*w+xx)*4;if(data[o+3]<128)continue;
    out.push([data[o],data[o+1],data[o+2]]);
  }
  return out;
}

function kmeansOK(samples,k,seed){
  const rng=mulberry32(seed||1234);
  const pts=samples.map(s=>srgb2oklab(s[0],s[1],s[2]));
  if(pts.length<k)k=Math.max(1,pts.length);
  const cen=[pts[(rng()*pts.length)|0].slice()];
  while(cen.length<k){
    let sum=0;const ds=pts.map(p=>{let m=Infinity;for(const c of cen){const d0=p[0]-c[0],d1=p[1]-c[1],d2=p[2]-c[2];const dd=d0*d0+d1*d1+d2*d2;if(dd<m)m=dd;}sum+=m;return m;});
    let r=rng()*sum,idx=0;for(let i=0;i<ds.length;i++){r-=ds[i];if(r<=0){idx=i;break;}}
    cen.push(pts[idx].slice());
  }
  const asn=new Int32Array(pts.length);
  for(let it=0;it<16;it++){
    const sums=Array.from({length:cen.length},()=>[0,0,0,0]);
    for(let i=0;i<pts.length;i++){const p=pts[i];let m=Infinity,mi=0;
      for(let j=0;j<cen.length;j++){const c=cen[j],d0=p[0]-c[0],d1=p[1]-c[1],d2=p[2]-c[2];const dd=d0*d0+d1*d1+d2*d2;if(dd<m){m=dd;mi=j;}}
      asn[i]=mi;const t=sums[mi];t[0]+=p[0];t[1]+=p[1];t[2]+=p[2];t[3]++;}
    for(let j=0;j<cen.length;j++)if(sums[j][3]){cen[j]=[sums[j][0]/sums[j][3],sums[j][1]/sums[j][3],sums[j][2]/sums[j][3]];}
  }
  // back to sRGB via mean of members (avoids OKLab->sRGB inverse)
  const acc=Array.from({length:cen.length},()=>[0,0,0,0]);
  for(let i=0;i<samples.length;i++){const t=acc[asn[i]];t[0]+=samples[i][0];t[1]+=samples[i][1];t[2]+=samples[i][2];t[3]++;}
  const out=[];
  for(let j=0;j<cen.length;j++)if(acc[j][3]>0)out.push({r:Math.round(acc[j][0]/acc[j][3]),g:Math.round(acc[j][1]/acc[j][3]),b:Math.round(acc[j][2]/acc[j][3]),n:acc[j][3]});
  out.sort((a,b)=>b.n-a.n);
  return out;
}

const dist2 = (r,g,b,c)=>{const dr=r-c.r,dg=g-c.g,db=b-c.b;return dr*dr+dg*dg+db*db;}

const lum = c => 0.299*c.r+0.587*c.g+0.114*c.b;

const sat = c => {const mx=Math.max(c.r,c.g,c.b),mn=Math.min(c.r,c.g,c.b);return mx===0?0:(mx-mn)/mx;}

const hex = (r,g,b)=>'#'+[r,g,b].map(v=>Math.max(0,Math.min(255,Math.round(v))).toString(16).padStart(2,'0')).join('').toUpperCase();

const hexToRgb = h=>{h=h.replace('#','');return{r:parseInt(h.slice(0,2),16),g:parseInt(h.slice(2,4),16),b:parseInt(h.slice(4,6),16)};}

function mergeByDeltaE(cents,thr){
  const out=cents.map(c=>({...c}));
  let merged=true;
  while(merged){
    merged=false;
    outer:
    for(let i=0;i<out.length;i++)for(let j=i+1;j<out.length;j++){
      const A=rgb2lab(out[i].r,out[i].g,out[i].b),B=rgb2lab(out[j].r,out[j].g,out[j].b);
      if(ciede2000(A[0],A[1],A[2],B[0],B[1],B[2])<thr){
        const remHex=hex(out[j].r,out[j].g,out[j].b),remN=out[j].n;
        const n=out[i].n+out[j].n;
        out[i]={r:Math.round((out[i].r*out[i].n+out[j].r*out[j].n)/n),
                g:Math.round((out[i].g*out[i].n+out[j].g*out[j].n)/n),
                b:Math.round((out[i].b*out[i].n+out[j].b*out[j].n)/n),n};
        if(sepDebugActive)sepDebugLog.push({stage:'mergeByDeltaE',hex:remHex,
          coveragePct:sepDebugTotalN?100*remN/sepDebugTotalN:0,
          absorbedInto:hex(out[i].r,out[i].g,out[i].b),betweenA:null,betweenB:null});
        out.splice(j,1);merged=true;break outer;
      }
    }
  }
  return out;
}

function pruneTransitionInks(cents,totalN){
  const keep=cents.map(()=>true);
  const covOf=i=>cents[i].n/Math.max(1,totalN);
  // near-neutral clusters (checker residue, AA greys, sky) prune aggressively;
  // chromatic clusters keep tight limits so legitimate desaturated inks
  // (e.g. from halftone scans) are never eaten
  const chromaOf=c=>{const L=rgb2lab(c.r,c.g,c.b);return Math.hypot(L[1],L[2]);};
  for(let i=0;i<cents.length;i++){
    const neutral=chromaOf(cents[i])<12;
    if(covOf(i)>=(neutral?0.12:0.06))continue;
    const lineTol=neutral?30:26;
    const P=cents[i];
    for(let a=0;a<cents.length&&keep[i];a++){
      if(a===i||!keep[a])continue;
      for(let b=a+1;b<cents.length;b++){
        if(b===i||!keep[b])continue;
        const A=cents[a],B=cents[b];
        const vx=B.r-A.r,vy=B.g-A.g,vz=B.b-A.b;
        const vl=vx*vx+vy*vy+vz*vz;if(vl<100)continue;
        let t=((P.r-A.r)*vx+(P.g-A.g)*vy+(P.b-A.b)*vz)/vl;
        if(t<0.12||t>0.88)continue;
        const qx=A.r+t*vx-P.r,qy=A.g+t*vy-P.g,qz=A.b+t*vz-P.b;
        if(Math.sqrt(qx*qx+qy*qy+qz*qz)<lineTol){
          keep[i]=false;
          if(sepDebugActive)sepDebugLog.push({stage:'pruneTransitionInks',hex:hex(P.r,P.g,P.b),
            coveragePct:100*covOf(i),absorbedInto:null,betweenA:hex(A.r,A.g,A.b),betweenB:hex(B.r,B.g,B.b)});
          break;
        }
      }
    }
  }
  const out=cents.filter((c,i)=>keep[i]);
  return out.length>=2?out:cents;
}

function mergeSatellites(cents){
  let changed=true;
  while(changed){
    changed=false;
    cents.sort((a,b)=>a.n-b.n);
    for(let i=0;i<cents.length&&!changed;i++){
      const Li=rgb2lab(cents[i].r,cents[i].g,cents[i].b);
      for(let j=0;j<cents.length;j++){
        if(j===i||cents[j].n<cents[i].n*2.5)continue;
        const Lj=rgb2lab(cents[j].r,cents[j].g,cents[j].b);
        if(ciede2000(Li[0],Li[1],Li[2],Lj[0],Lj[1],Lj[2])<8){
          const absHex=hex(cents[i].r,cents[i].g,cents[i].b),absN=cents[i].n;
          const n=cents[i].n+cents[j].n;
          cents[j]={r:Math.round((cents[i].r*cents[i].n+cents[j].r*cents[j].n)/n),
                    g:Math.round((cents[i].g*cents[i].n+cents[j].g*cents[j].n)/n),
                    b:Math.round((cents[i].b*cents[i].n+cents[j].b*cents[j].n)/n),n};
          if(sepDebugActive)sepDebugLog.push({stage:'mergeSatellites',hex:absHex,
            coveragePct:sepDebugTotalN?100*absN/sepDebugTotalN:0,
            absorbedInto:hex(cents[j].r,cents[j].g,cents[j].b),betweenA:null,betweenB:null});
          cents.splice(i,1);changed=true;break;
        }
      }
    }
  }
  cents.sort((a,b)=>b.n-a.n);
  return cents;
}

function autoK(samples,maxK){
  // over-cluster then ΔE-merge = robust ink count on flattened art
  const cents=kmeansOK(samples,Math.min(maxK||10,10),1234);
  const kept=cents.filter(c=>c.n>=samples.length*0.012);
  const merged=mergeByDeltaE(kept,4.0);
  const total=samples.length;
  return Math.max(2,Math.min(maxK||8,mergeSatellites(pruneTransitionInks(merged,total)).length));
}

const BASIC=[['Black',10,10,10],['White',245,245,245],['Gray',128,128,128],['Silver',190,190,190],
['Red',200,20,20],['Maroon',120,20,25],['Orange',230,120,30],['Gold',242,180,40],['Yellow',240,225,60],
['Olive',130,130,40],['Lime',120,200,60],['Green',40,160,70],['Teal',40,150,150],['Cyan',60,200,210],
['Blue',40,80,200],['Navy',25,35,90],['Purple',120,50,160],['Violet',150,100,210],['Magenta',210,40,140],
['Pink',235,150,175],['Brown',120,75,45],['Tan',208,178,140],['Cream',246,236,212]];

function nameFor(r,g,b){let best='Color',bd=Infinity;for(const[n,br,bg,bb]of BASIC){const d=(r-br)**2+(g-bg)**2+(b-bb)**2;if(d<bd){bd=d;best=n;}}return best;}

function kmeans(samples,k,iters=14){
  if(samples.length<k)k=Math.max(1,samples.length);
  const cen=[samples[(Math.random()*samples.length)|0].slice()];
  while(cen.length<k){
    let sum=0;const ds=samples.map(s=>{let m=Infinity;for(const c of cen){const dr=s[0]-c[0],dg=s[1]-c[1],db=s[2]-c[2];const dd=dr*dr+dg*dg+db*db;if(dd<m)m=dd;}sum+=m;return m;});
    let r=Math.random()*sum,idx=0;for(let i=0;i<ds.length;i++){r-=ds[i];if(r<=0){idx=i;break;}}
    cen.push(samples[idx].slice());
  }
  for(let it=0;it<iters;it++){
    const sums=Array.from({length:cen.length},()=>[0,0,0,0]);
    for(const s of samples){let m=Infinity,mi=0;for(let i=0;i<cen.length;i++){const dr=s[0]-cen[i][0],dg=s[1]-cen[i][1],db=s[2]-cen[i][2];const dd=dr*dr+dg*dg+db*db;if(dd<m){m=dd;mi=i;}}const t=sums[mi];t[0]+=s[0];t[1]+=s[1];t[2]+=s[2];t[3]++;}
    for(let i=0;i<cen.length;i++)if(sums[i][3]){cen[i]=[sums[i][0]/sums[i][3],sums[i][1]/sums[i][3],sums[i][2]/sums[i][3]];}
  }
  return cen.map(c=>({r:Math.round(c[0]),g:Math.round(c[1]),b:Math.round(c[2])}));
}
