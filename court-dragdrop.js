
/* KATOONz Queue v6.0.7 — Touch + Mouse Drag & Drop before play */
(()=>{
  "use strict";

  if(typeof state==="undefined" || typeof save!=="function" || typeof render!=="function"){
    console.error("DragDrop: core app not ready");
    return;
  }

  let drag=null;
  let holdTimer=null;
  let pointerStart=null;
  let suppressClickUntil=0;

  function courtById(id){return state.courts.find(c=>Number(c.id)===Number(id))}
  function memberName(id){return member(id)?.name || ("ID "+id)}
  function isPrePlayCourt(c){return !!c && c.state!=="playing"}

  function clearHighlights(){
    document.querySelectorAll(".drag-over,.drag-over-queue,.drag-active-source")
      .forEach(el=>el.classList.remove("drag-over","drag-over-queue","drag-active-source"));
  }

  function removeGhost(){
    drag?.ghost?.remove();
  }

  function cancelDrag(){
    if(holdTimer){clearTimeout(holdTimer);holdTimer=null}
    clearHighlights();
    removeGhost();
    drag=null;
    pointerStart=null;
  }

  function makeGhost(mid,x,y){
    const g=document.createElement("div");
    g.className="drag-ghost";
    g.textContent=memberName(mid);
    document.body.appendChild(g);
    g.style.left=x+"px";
    g.style.top=y+"px";
    return g;
  }

  function beginDrag(meta, sourceEl, e){
    if(drag)return;
    drag={...meta,sourceEl,ghost:makeGhost(meta.memberId,e.clientX,e.clientY)};
    sourceEl.classList.add("drag-active-source");
    suppressClickUntil=Date.now()+500;
    if(sourceEl.setPointerCapture){
      try{sourceEl.setPointerCapture(e.pointerId)}catch(_){}
    }
  }

  function updateGhost(x,y){
    if(drag?.ghost){
      drag.ghost.style.left=x+"px";
      drag.ghost.style.top=y+"px";
    }
  }

  function targetAt(x,y){
    const el=document.elementFromPoint(x,y);
    if(!el)return null;
    const slot=el.closest?.(".court-slot");
    if(slot)return {type:"slot",el:slot};
    const queue=el.closest?.("#todayQueue,.queue-row");
    if(queue)return {type:"queue",el:queue};
    return null;
  }

  function markTarget(t){
    clearHighlights();
    if(drag?.sourceEl)drag.sourceEl.classList.add("drag-active-source");
    if(!t)return;
    if(t.type==="slot")t.el.classList.add("drag-over");
    if(t.type==="queue")t.el.classList.add("drag-over-queue");
  }

  function normalizeCourtState(c){
    if(!c || c.state==="playing")return;
    c.state=c.slots.some(Boolean)?"called":"idle";
    c.startedAt=null;
  }

  function refreshStatusesAfterManualMove(){
    const prePlayIds=new Set();
    state.courts.forEach(c=>{
      if(c.state!=="playing")c.slots.filter(Boolean).forEach(mid=>prePlayIds.add(Number(mid)));
    });

    state.today.forEach(p=>{
      if(p.status==="playing")return;
      if(prePlayIds.has(Number(p.memberId))){
        p.status="called";
      }else if(p.status==="called"){
        p.status="waiting";
        p.waitStart=Date.now();
        p.queuePos=nextQueue();
      }
    });
  }

  function dropQueueToSlot(mid,targetCid,targetSlot){
    const c=courtById(targetCid);
    const incoming=todayPlayer(mid);
    if(!c || !incoming || incoming.status!=="waiting" || !isPrePlayCourt(c))return false;

    const oldId=c.slots[targetSlot];
    if(oldId && Number(oldId)===Number(mid))return false;

    if(oldId){
      const old=todayPlayer(Number(oldId));
      if(old){
        old.status="waiting";
        old.waitStart=Date.now();
        old.queuePos=nextQueue();
      }
    }

    c.slots[targetSlot]=Number(mid);
    incoming.status="called";
    normalizeCourtState(c);
    state.plan.items=[];
    save();
    render();
    return true;
  }

  function dropCourtToSlot(sourceCid,sourceSlot,targetCid,targetSlot){
    const a=courtById(sourceCid),b=courtById(targetCid);
    if(!a||!b||!isPrePlayCourt(a)||!isPrePlayCourt(b))return false;

    const sourceId=a.slots[sourceSlot];
    if(!sourceId)return false;
    if(Number(sourceCid)===Number(targetCid) && Number(sourceSlot)===Number(targetSlot))return false;

    const targetId=b.slots[targetSlot]||null;
    a.slots[sourceSlot]=targetId;
    b.slots[targetSlot]=sourceId;

    normalizeCourtState(a);
    normalizeCourtState(b);
    refreshStatusesAfterManualMove();
    state.plan.items=[];
    save();
    render();
    return true;
  }

  function dropCourtToQueue(sourceCid,sourceSlot){
    const c=courtById(sourceCid);
    if(!c||!isPrePlayCourt(c))return false;
    const mid=c.slots[sourceSlot];
    if(!mid)return false;

    c.slots[sourceSlot]=null;
    normalizeCourtState(c);

    const p=todayPlayer(Number(mid));
    if(p){
      p.status="waiting";
      p.waitStart=Date.now();
      p.queuePos=nextQueue();
    }
    state.plan.items=[];
    save();
    render();
    return true;
  }

  function finishDrop(e){
    if(!drag)return;
    const t=targetAt(e.clientX,e.clientY);
    let changed=false;

    if(t?.type==="slot"){
      const cid=Number(t.el.dataset.cid);
      const slot=Number(t.el.dataset.slot);
      const targetCourt=courtById(cid);
      if(!isPrePlayCourt(targetCourt)){
        changed=false;
      }else if(drag.type==="queue"){
        changed=dropQueueToSlot(drag.memberId,cid,slot);
      }else if(drag.type==="court"){
        changed=dropCourtToSlot(drag.sourceCid,drag.sourceSlot,cid,slot);
      }
    }else if(t?.type==="queue" && drag.type==="court"){
      changed=dropCourtToQueue(drag.sourceCid,drag.sourceSlot);
    }

    suppressClickUntil=Date.now()+550;
    clearHighlights();
    removeGhost();
    drag=null;
    pointerStart=null;
    return changed;
  }

  function bindDragSource(el,meta){
    if(el.dataset.dragBound==="1")return;
    el.dataset.dragBound="1";
    el.classList.add("drag-source-ready");

    el.addEventListener("pointerdown",e=>{
      if(e.button!==undefined && e.button!==0)return;
      if(e.target.closest("button,input,select") && !e.target.closest(".court-slot"))return;

      pointerStart={x:e.clientX,y:e.clientY,e,el,meta};

      // Mouse/pen starts immediately. Touch uses short hold to preserve scrolling.
      if(e.pointerType==="mouse" || e.pointerType==="pen"){
        beginDrag(meta,el,e);
      }else{
        holdTimer=setTimeout(()=>{
          holdTimer=null;
          if(pointerStart)beginDrag(meta,el,e);
        },230);
      }
    });

    el.addEventListener("pointermove",e=>{
      if(pointerStart && !drag){
        const dx=e.clientX-pointerStart.x,dy=e.clientY-pointerStart.y;
        if(Math.hypot(dx,dy)>12 && holdTimer){
          clearTimeout(holdTimer);holdTimer=null;pointerStart=null;
        }
      }
      if(!drag)return;
      e.preventDefault();
      updateGhost(e.clientX,e.clientY);
      markTarget(targetAt(e.clientX,e.clientY));
    },{passive:false});

    el.addEventListener("pointerup",e=>{
      if(holdTimer){clearTimeout(holdTimer);holdTimer=null}
      if(drag){
        e.preventDefault();
        finishDrop(e);
      }
      pointerStart=null;
    });

    el.addEventListener("pointercancel",cancelDrag);

    // Prevent the old tap-to-replace modal from firing after a drag.
    el.addEventListener("click",e=>{
      if(Date.now()<suppressClickUntil){
        e.preventDefault();
        e.stopImmediatePropagation();
      }
    },true);
  }

  function decorateDragDrop(){
    // Waiting queue -> court
    document.querySelectorAll("#todayQueue .queue-row").forEach(row=>{
      const idEl=row.querySelector("[data-id]");
      if(!idEl)return;
      const mid=Number(idEl.dataset.id);
      const p=todayPlayer(mid);
      if(p?.status==="waiting"){
        row.dataset.dragMid=String(mid);
        bindDragSource(row,{type:"queue",memberId:mid});
      }
    });

    // Court slot -> other slot / queue, but only before playing.
    document.querySelectorAll(".court-slot").forEach(slot=>{
      const cid=Number(slot.dataset.cid),idx=Number(slot.dataset.slot);
      const c=courtById(cid);
      if(!c)return;

      if(c.state==="playing"){
        slot.classList.add("drag-locked");
        return;
      }

      slot.classList.add("drag-drop-ready");
      const mid=c.slots[idx];
      if(mid){
        bindDragSource(slot,{
          type:"court",
          memberId:Number(mid),
          sourceCid:cid,
          sourceSlot:idx
        });
      }
    });

    // A partial manually-filled court must not start until all 4 slots are filled.
    document.querySelectorAll(".play-btn").forEach(btn=>{
      const c=courtById(Number(btn.dataset.id));
      if(c && c.state==="called" && c.slots.some(x=>!x)){
        btn.disabled=true;
        btn.title="ต้องมีผู้เล่นครบ 4 คนก่อน";
      }
    });

    // Update helper text
    document.querySelectorAll(".court-card").forEach(card=>{
      const anySlot=card.querySelector(".court-slot");
      const c=anySlot?courtById(Number(anySlot.dataset.cid)):null;
      const hint=card.querySelector(".swap-hint");
      if(!hint||!c)return;

      if(c.state==="playing"){
        hint.textContent="🔒 กำลังเล่น · ล็อกการลากเพื่อป้องกันสลับผิด";
      }else{
        hint.innerHTML='↕️ <b>ลากชื่อได้</b> · จากคิวมาใส่สนาม / ลากสลับในสนาม / ลากข้ามสนามก่อนกดเล่น';
      }

      if(!card.querySelector(".drag-help") && c.state!=="playing"){
        const help=document.createElement("div");
        help.className="drag-help";
        help.innerHTML="📱 มือถือ: แตะค้างสั้น ๆ แล้วลาก · 💻 คอม: คลิกค้างแล้วลาก";
        hint.insertAdjacentElement("afterend",help);
      }
    });
  }

  const baseRender=render;
  window.render=render=function(){
    baseRender();
    requestAnimationFrame(decorateDragDrop);
  };

  document.addEventListener("pointerup",e=>{
    if(drag)finishDrop(e);
  },true);
  document.addEventListener("pointercancel",cancelDrag,true);

  decorateDragDrop();
})();
