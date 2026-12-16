import cv2, numpy as np, sys, json
from PIL import Image
SRC={"artemis-patch":"raw/artemis-patch_0.png","astro-icecream":"raw/astro-icecream_0.png","barton-tool":"raw/barton-tool_0.png",
 "capecod":"raw/capecod_0.png","cg-fresh":"raw/cg-fresh_0.png","cg-speedwipe":"raw/cg-speedwipe_0.png","cg-towels":"raw/cg-towels_0.png",
 "fl-chalk":"raw/x_fl-chalk_5.png","goruck-patch":"raw/goruck-patch_0.png","gr-straps":"raw/gr-straps_0.png","ifixit-jimmy":"raw/ifixit-jimmy_0.png",
 "jacobsen-salt":"raw/x_js-kosher_0.png","lego-60442":"raw/lego-60442_0.png","m5-atom":"raw/m5-atom_0.png","momo-crunch":"raw/momo-crunch_0.png",
 "pico2w":"raw/pico2w_0.png","rep-socks":"raw/rep-socks_0.png","westland-glass":"raw/westland-glass_0.png","xiao-s3":"raw/xiao-s3_0.png"}
PICK_TOP={"fl-chalk"}
def cut(iid, path):
    im=Image.open(path).convert("RGBA"); im.thumbnail((900,900))
    if iid=="m5-atom":
        w0,h0=im.size; im=im.crop((int(w0*.03),int(h0*.03),int(w0*.97),int(h0*.97)))
    a0=np.array(im)
    if iid=="momo-crunch":
        hh,ww=a0.shape[:2]; bc=np.median(np.concatenate([a0[:3,:,:3].reshape(-1,3),a0[:,-3:,:3].reshape(-1,3)]),0).astype(np.uint8); a0[:int(hh*.37),:int(ww*.56),:3]=bc
    if iid=="jacobsen-salt":
        return cut_rect(iid,a0)
    rgb=a0[...,:3].astype(np.float32); alpha_in=a0[...,3]
    h,w=alpha_in.shape
    if alpha_in.min()<10 and (alpha_in<10).mean()>0.05:   # already transparent
        mask=(alpha_in>8).astype(np.uint8)
        fg=rgb; bgc=np.array([255,255,255],np.float32)
    else:
        border=np.concatenate([rgb[:4].reshape(-1,3),rgb[-4:].reshape(-1,3),rgb[:,:4].reshape(-1,3),rgb[:,-4:].reshape(-1,3)])
        bgc=np.median(border,0)
        diff=np.sqrt(((rgb-bgc)**2).sum(-1))
        # also tolerate smooth gradients: local bg estimate via large blur of border-filled image
        lo=diff<14
        # border-connected background
        ff=np.zeros((h+2,w+2),np.uint8); seed=(lo*255).astype(np.uint8)
        num,lab=cv2.connectedComponents(seed,connectivity=4)
        edge_labels=set(np.unique(np.concatenate([lab[0],lab[-1],lab[:,0],lab[:,-1]])))-{0}
        sure_bg=np.isin(lab,list(edge_labels))
        gc=np.full((h,w),cv2.GC_PR_FGD,np.uint8)
        gc[diff<24]=cv2.GC_PR_BGD
        gc[sure_bg]=cv2.GC_BGD
        gc[diff>70]=cv2.GC_FGD
        bgm=np.zeros((1,65),np.float64); fgm=np.zeros((1,65),np.float64)
        try:
            cv2.grabCut(rgb.astype(np.uint8)[...,::-1].copy(),gc,None,bgm,fgm,4,cv2.GC_INIT_WITH_MASK)
        except Exception as e: print("grabcut fail",iid,e)
        mask=((gc==cv2.GC_FGD)|(gc==cv2.GC_PR_FGD)).astype(np.uint8)
        fg=rgb
    # morphology cleanup
    mask=cv2.morphologyEx(mask,cv2.MORPH_OPEN,np.ones((7,7) if iid=="momo-crunch" else (3,3),np.uint8))
    num,lab,stats,cent=cv2.connectedComponentsWithStats(mask,connectivity=8)
    if num>1:
        areas=stats[1:,cv2.CC_STAT_AREA]; big=areas.max()
        if iid in PICK_TOP:
            cands=[i+1 for i,a in enumerate(areas) if a>0.3*big]; keep=[min(cands,key=lambda i:stats[i,cv2.CC_STAT_TOP])]
        else:
            keep=[i+1 for i,a in enumerate(areas) if a>=0.12*big]
        mask=np.isin(lab,keep).astype(np.uint8)
    # fill holes (except glass)
    if iid not in ("westland-glass",):
        inv=(1-mask).astype(np.uint8); num,lab=cv2.connectedComponents(inv,connectivity=4)
        edge=set(np.unique(np.concatenate([lab[0],lab[-1],lab[:,0],lab[:,-1]])))
        holes=~np.isin(lab,list(edge)); mask[holes]=1
    glass_hull=None
    if iid=="westland-glass":
        cnts,_=cv2.findContours(mask,cv2.RETR_EXTERNAL,cv2.CHAIN_APPROX_SIMPLE); hull=cv2.convexHull(np.vstack(cnts))
        hm=np.zeros_like(mask); cv2.fillPoly(hm,[hull],1); glass_hull=hm
    # soft alpha
    m=mask.astype(np.float32); soft=cv2.GaussianBlur(m,(0,0),1.1); alpha=np.clip(np.minimum(soft*1.6, 1.0)*m + soft*(1-m)*0.9,0,1)
    alpha=cv2.GaussianBlur(alpha,(0,0),0.6)
    if glass_hull is not None:
        g=cv2.GaussianBlur(glass_hull.astype(np.float32),(0,0),1.0); alpha=np.maximum(alpha,g*0.42)
    # defringe toward fg color
    a=np.clip(alpha,1e-3,1)[...,None]; col=np.clip((fg-(1-a)*bgc)/a,0,255)
    col=np.where(alpha[...,None]>0.98,fg,col)
    out=np.dstack([col,alpha*255]).astype(np.uint8)
    ys,xs=np.where(alpha>0.05); y0,y1,x0,x1=ys.min(),ys.max(),xs.min(),xs.max()
    pad=int(max(y1-y0,x1-x0)*0.02)+2
    y0=max(0,y0-pad); x0=max(0,x0-pad); y1=min(h-1,y1+pad); x1=min(w-1,x1+pad)
    o=Image.fromarray(out[y0:y1+1,x0:x1+1],"RGBA"); o.thumbnail((480,480),Image.LANCZOS)
    o.save(f"cut/{iid}.webp","WEBP",quality=86,method=6); o.save(f"cut/{iid}.png")
    return iid,o.size
def cut_rect(iid,a0):
    rgb=a0[...,:3].copy(); h,w=rgb.shape[:2]
    gc=np.zeros((h,w),np.uint8); rect=(int(w*.30),int(h*.18),int(w*.40),int(h*.78))
    bgm=np.zeros((1,65),np.float64); fgm=np.zeros((1,65),np.float64)
    cv2.grabCut(rgb[...,::-1].copy(),gc,rect,bgm,fgm,6,cv2.GC_INIT_WITH_RECT)
    mask=((gc==1)|(gc==3)).astype(np.uint8)
    mask=cv2.morphologyEx(mask,cv2.MORPH_OPEN,np.ones((5,5),np.uint8))
    num,lab,stats,_=cv2.connectedComponentsWithStats(mask,8); i=1+np.argmax(stats[1:,cv2.CC_STAT_AREA]); mask=(lab==i).astype(np.uint8)
    m=mask.astype(np.float32); alpha=cv2.GaussianBlur(m,(0,0),1.0)
    out=np.dstack([rgb,alpha*255]).astype(np.uint8)
    ys,xs=np.where(alpha>0.05); y0,y1,x0,x1=ys.min(),ys.max(),xs.min(),xs.max()
    o=Image.fromarray(out[y0:y1+1,x0:x1+1],"RGBA"); o.thumbnail((480,480),Image.LANCZOS)
    o.save(f"cut/{iid}.webp","WEBP",quality=86,method=6); o.save(f"cut/{iid}.png"); return iid,o.size
res=[cut(k,v) for k,v in SRC.items()]
print(res)
# contact sheet on red/green backgrounds
S=200; cols=5; rows=(len(res)+cols-1)//cols
sh=Image.new("RGB",(cols*S,rows*S),(180,20,30))
for k,(iid,_) in enumerate(res):
    o=Image.open(f"cut/{iid}.png"); o.thumbnail((S-10,S-10)); bg=Image.new("RGB",(S,S),(180,20,30) if k%2==0 else (20,110,50)); bg.paste(o,((S-o.width)//2,(S-o.height)//2),o); sh.paste(bg,((k%cols)*S,(k//cols)*S))
sh.save("cutsheet.jpg",quality=85)
