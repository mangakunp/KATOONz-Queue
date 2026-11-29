
/* KATOONz Queue v6.1.0 — New Day keeps Player Library */
(()=>{
  "use strict";

  const btn=document.querySelector("#newDayBtn");
  if(!btn || typeof state==="undefined")return;

  function resetTodayOnly(){
    // Archive current day BEFORE clearing it.
    try{
      if(typeof syncArchive==="function")syncArchive();
    }catch(e){console.warn("archive before new day",e)}

    // KEEP:
    // state.members        -> permanent player library
    // state.pairingRules   -> custom pairing rules
    // state.archive        -> history summary
    // state.costs rates/QR -> reusable settings
    // court count/names    -> venue setup

    state.today=[];
    state.shuttleCount=0;
    state.queueCounter=0;
    state.history=[];
    state.plan={items:[]};

    // Keep the current courts and their names, but empty every court.
    if(Array.isArray(state.courts) && state.courts.length){
      state.courts=state.courts.map((c,i)=>({
        ...c,
        id:Number(c.id)||i+1,
        name:String(c.name ?? (i+1)),
        slots:[null,null,null,null],
        state:"idle",
        startedAt:null
      }));
    }else{
      state.courts=[
        {id:1,name:"1",slots:[null,null,null,null],state:"idle",startedAt:null},
        {id:2,name:"2",slots:[null,null,null,null],state:"idle",startedAt:null}
      ];
    }

    // Preserve prices, court count and QR, but clear today's miscellaneous charge.
    if(state.costs && typeof state.costs==="object"){
      state.costs.other=0;
      state.costs.courtCount=state.courts.length;
    }

    // Local date (avoids UTC date switching around midnight in Thailand).
    const d=new Date();
    const y=d.getFullYear();
    const m=String(d.getMonth()+1).padStart(2,"0");
    const day=String(d.getDate()).padStart(2,"0");
    state.sessionDate=`${y}-${m}-${day}`;

    // save() is the cloud+local mirror save in Online Sync versions.
    save();
    render();
    if(typeof showPage==="function")showPage("playersPage");
  }

  // Replace the destructive onclick installed by app.js.
  btn.onclick=()=>{
    const memberCount=Array.isArray(state.members)?state.members.length:0;
    const todayCount=Array.isArray(state.today)?state.today.length:0;

    const ok=confirm(
      "เริ่มวันใหม่?\n\n"+
      "ระบบจะล้างเฉพาะข้อมูลการเล่นของวันนี้ เช่น คิว สนาม เกม และจำนวนลูกแบด\n\n"+
      `✅ คลังผู้เล่น ${memberCount} คน จะไม่ถูกลบ\n`+
      "✅ ระดับมือ/แถบสี จะไม่ถูกลบ\n"+
      "✅ Custom Pairing Rules จะไม่ถูกลบ\n"+
      "✅ ชื่อและจำนวนสนามจะยังอยู่\n\n"+
      `ผู้เล่นวันนี้ ${todayCount} คน จะถูกนำออกจากรายการวันนี้`
    );
    if(!ok)return;
    resetTodayOnly();
  };
})();
