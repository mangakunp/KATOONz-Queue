
/* KATOONz Queue v6.0.6 — Online-only PIN Sync */
(()=>{
  "use strict";

  const PIN_KEY="katoonz_queue_pin_room_v606";
  const DEVICE_KEY="katoonz_queue_device_id_v606";
  let db=null,auth=null,roomRef=null,roomId=null;
  let applyingRemote=false,connected=false,ready=false,lastRemoteVersion=0;
  let cloudSaveTimer=null;
  let originalSave=null,originalRender=null;

  function $(s){return document.querySelector(s)}
  function status(text,kind="offline"){
    const dot=$("#pinSyncDot"),txt=$("#pinSyncStatus");
    if(dot){dot.classList.remove("online","offline","syncing");dot.classList.add(kind)}
    if(txt)txt.textContent=text;
  }
  function maskPin(pin){return pin?`${pin.slice(0,2)}••${pin.slice(-2)}`:"••••••"}
  function setConnectedUI(on,pin=""){
    $("#pinSyncConnect")?.classList.toggle("hidden",on);
    $("#pinSyncConnected")?.classList.toggle("hidden",!on);
    if($("#pinRoomMasked"))$("#pinRoomMasked").textContent=maskPin(pin);
  }
  function onlineGuard(){
    const blocked=!navigator.onLine || !connected || !ready;
    document.querySelectorAll("main button, main input, main select").forEach(el=>{
      // Pairing / navigation may remain visible, but editing is disabled until sync is ready.
      el.classList.toggle("cloud-disabled",blocked);
    });
    document.querySelectorAll(".nav-btn,#mobileBottomNav button,#menuBtn,.font-btn").forEach(el=>{
      el.classList.remove("cloud-disabled");
    });
  }

  function deviceId(){
    let id=sessionStorage.getItem(DEVICE_KEY);
    if(!id){
      id="d_"+Math.random().toString(36).slice(2,10)+"_"+Date.now().toString(36);
      sessionStorage.setItem(DEVICE_KEY,id);
    }
    return id;
  }

  async function hashPin(pin){
    const data=new TextEncoder().encode("KATOONz-Queue-v606:"+pin);
    const buf=await crypto.subtle.digest("SHA-256",data);
    return [...new Uint8Array(buf)].map(b=>b.toString(16).padStart(2,"0")).join("").slice(0,32);
  }

  function stripTransient(s){
    // JSON copy protects Firebase from functions/undefined and prevents mutation.
    const clone=JSON.parse(JSON.stringify(s||{}));
    return clone;
  }

  function snapshotPayload(){
    return {
      version:Date.now(),
      updatedBy:deviceId(),
      state:stripTransient(window.state),
      handLevels:loadHandLevels(),
      schema:"ktqm-v6.0.6"
    };
  }

  function loadHandLevels(){
    try{
      return JSON.parse(localStorage.getItem("katoonz_member_hand_levels_v6")||"{}")||{};
    }catch(e){return {}}
  }

  function saveHandLevels(map){
    try{localStorage.setItem("katoonz_member_hand_levels_v6",JSON.stringify(map||{}))}catch(e){}
    if(typeof levelMap!=="undefined"){
      Object.keys(levelMap).forEach(k=>delete levelMap[k]);
      Object.assign(levelMap,map||{});
    }
  }

  function normalizeRemoteState(remoteState){
    if(!remoteState || typeof remoteState!=="object")return null;
    const clone=JSON.parse(JSON.stringify(remoteState));

    if(!Array.isArray(clone.members))clone.members=[];
    if(!Array.isArray(clone.today))clone.today=[];
    if(!Array.isArray(clone.courts))clone.courts=[];
    if(!Array.isArray(clone.history))clone.history=[];
    if(!clone.costs||typeof clone.costs!=="object")clone.costs={courtRate:120,courtCount:2,hours:2,shuttleRate:45,other:0};
    if(!clone.plan||typeof clone.plan!=="object")clone.plan={items:[]};
    if(!Array.isArray(clone.plan.items))clone.plan.items=[];
    if(!clone.ui||typeof clone.ui!=="object")clone.ui={fontSize:"md",pairingMode:"balanced"};

    // Firebase arrays with null holes may arrive as objects; reconstruct court slots.
    clone.courts=clone.courts.map((c,i)=>{
      const x={...c};
      let slots=x.slots;
      if(!Array.isArray(slots)){
        const arr=[null,null,null,null];
        if(slots&&typeof slots==="object"){
          Object.keys(slots).forEach(k=>{
            const idx=Number(k);
            if(Number.isInteger(idx)&&idx>=0&&idx<4)arr[idx]=slots[k]===0?null:slots[k];
          });
        }
        slots=arr;
      }
      x.slots=[0,1,2,3].map(j=>slots[j]===0?null:(slots[j]??null));
      if(!x.id)x.id=i+1;
      return x;
    });

    return clone;
  }

  async function pushCloudNow(){
    if(!connected||!ready||!roomRef||applyingRemote||!navigator.onLine)return;
    status("กำลัง Sync…","syncing");
    try{
      await roomRef.child("data").set(snapshotPayload());
      status("Sync แล้ว · ออนไลน์","online");
    }catch(e){
      console.error(e);
      status("Sync ไม่สำเร็จ","offline");
    }
  }

  function queueCloudSave(){
    if(cloudSaveTimer)clearTimeout(cloudSaveTimer);
    cloudSaveTimer=setTimeout(pushCloudNow,220);
  }

  async function joinPin(pin,{silent=false}={}){
    pin=String(pin||"").replace(/\D/g,"").slice(0,6);
    if(pin.length!==6){
      if(!silent)alert("กรุณาใส่ PIN ตัวเลข 6 หลัก");
      return false;
    }
    if(!navigator.onLine){
      if(!silent)alert("ต้องเชื่อมต่ออินเทอร์เน็ตก่อน");
      return false;
    }

    status("กำลังเชื่อมต่อ…","syncing");
    roomId=await hashPin(pin);
    roomRef=db.ref("pinRooms/"+roomId);

    const snap=await roomRef.child("data").once("value");
    const existing=snap.val();

    connected=true;ready=false;
    sessionStorage.setItem(PIN_KEY,pin);
    setConnectedUI(true,pin);

    if(existing?.state){
      applyingRemote=true;
      const normalized=normalizeRemoteState(existing.state);
      if(normalized){
        window.state=normalized;
        // The core functions close over the global state variable; assignment to state is required.
        try{state=normalized}catch(e){}
        saveHandLevels(existing.handLevels||{});
        lastRemoteVersion=Number(existing.version)||0;
        if(originalRender)originalRender();
      }
      applyingRemote=false;
    }else{
      // First device creates the room from its current state/library.
      await roomRef.child("meta").set({
        createdAt:firebase.database.ServerValue.TIMESTAMP,
        schema:"ktqm-v6.0.6"
      });
    }

    roomRef.child("data").off();
    roomRef.child("data").on("value",snap2=>{
      const data=snap2.val();
      if(!data||!data.state)return;
      const version=Number(data.version)||0;
      if(data.updatedBy===deviceId() && version<=lastRemoteVersion)return;
      if(version<lastRemoteVersion)return;

      applyingRemote=true;
      const normalized=normalizeRemoteState(data.state);
      if(normalized){
        try{state=normalized}catch(e){}
        window.state=normalized;
        saveHandLevels(data.handLevels||{});
        lastRemoteVersion=version;
        if(originalRender)originalRender();
      }
      applyingRemote=false;
      status("รับข้อมูลล่าสุดแล้ว","online");
      onlineGuard();
    });

    ready=true;
    if(!existing?.state)await pushCloudNow();
    status("Sync แล้ว · ออนไลน์","online");
    onlineGuard();
    return true;
  }

  function disconnectPin(){
    if(roomRef)roomRef.child("data").off();
    roomRef=null;roomId=null;connected=false;ready=false;
    sessionStorage.removeItem(PIN_KEY);
    setConnectedUI(false);
    status("ยังไม่ได้เชื่อมต่อ","offline");
    onlineGuard();
  }

  async function initFirebase(){
    try{
      // Online-only: remove old PWA workers/caches so stale offline files do not run.
      if("serviceWorker" in navigator){
        const regs=await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map(r=>r.unregister()));
      }
      if("caches" in window){
        const keys=await caches.keys();
        await Promise.all(keys.map(k=>caches.delete(k)));
      }

      if(!window.firebase || !window.KTQM_FIREBASE_CONFIG)throw new Error("Firebase libraries/config missing");
      if(!firebase.apps.length)firebase.initializeApp(window.KTQM_FIREBASE_CONFIG);
      auth=firebase.auth();
      db=firebase.database();

      await auth.signInAnonymously();

      originalSave=window.save || save;
      originalRender=window.render || render;

      // Cloud is the primary persistence path.
      window.save=save=function(){
        if(!applyingRemote)queueCloudSave();
      };

      // Preserve rendering behavior and update sync status afterwards.
      window.render=render=function(){
        originalRender();
        onlineGuard();
      };

      $("#pinSyncJoinBtn")?.addEventListener("click",()=>joinPin($("#pinSyncInput")?.value));
      $("#pinSyncInput")?.addEventListener("input",e=>{
        e.target.value=e.target.value.replace(/\D/g,"").slice(0,6);
      });
      $("#pinSyncInput")?.addEventListener("keydown",e=>{
        if(e.key==="Enter")joinPin(e.target.value);
      });
      $("#pinSyncDisconnectBtn")?.addEventListener("click",disconnectPin);

      window.addEventListener("online",()=>{
        status(connected?"กลับมาออนไลน์ · กำลัง Sync…":"ออนไลน์ · ใส่ PIN เพื่อเชื่อมต่อ",connected?"syncing":"offline");
        onlineGuard();
        if(connected)pushCloudNow();
      });
      window.addEventListener("offline",()=>{
        status("Offline · แก้ไขไม่ได้","offline");
        onlineGuard();
      });

      const oldPin=sessionStorage.getItem(PIN_KEY);
      if(oldPin){
        if($("#pinSyncInput"))$("#pinSyncInput").value=oldPin;
        await joinPin(oldPin,{silent:true});
      }else{
        status("ออนไลน์ · ใส่ PIN 6 หลัก","offline");
        onlineGuard();
      }
    }catch(e){
      console.error(e);
      status("เชื่อม Firebase ไม่สำเร็จ","offline");
      onlineGuard();
    }
  }

  initFirebase();
})();
