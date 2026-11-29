
/* KATOONz Queue v6.1.0 — Robust Online PIN Sync + Refresh-safe mirror */
(()=>{
  "use strict";

  const PIN_KEY="katoonz_queue_pin_room_v608";
  const OLD_PIN_KEYS=["katoonz_queue_pin_room_v606","katoonz_queue_pin_room_v607"];
  const MIRROR_KEY="katoonz_queue_cloud_mirror_v608";
  const CORE_KEY="katoonz_tomo_v5_offline";
  const DEVICE_KEY="katoonz_queue_device_id_v608";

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
      el.classList.toggle("cloud-disabled",blocked);
    });
    document.querySelectorAll(".nav-btn,#mobileBottomNav button,#menuBtn,.font-btn").forEach(el=>{
      el.classList.remove("cloud-disabled");
    });
  }

  function deviceId(){
    let id=localStorage.getItem(DEVICE_KEY);
    if(!id){
      id="d_"+Math.random().toString(36).slice(2,10)+"_"+Date.now().toString(36);
      localStorage.setItem(DEVICE_KEY,id);
    }
    return id;
  }

  async function hashPin(pin){
    const data=new TextEncoder().encode("KATOONz-Queue-v606:"+pin);
    const buf=await crypto.subtle.digest("SHA-256",data);
    return [...new Uint8Array(buf)].map(b=>b.toString(16).padStart(2,"0")).join("").slice(0,32);
  }

  function clone(x){return JSON.parse(JSON.stringify(x||{}))}

  function loadHandLevels(){
    try{return JSON.parse(localStorage.getItem("katoonz_member_hand_levels_v61")||"{}")||{}}
    catch(e){return {}}
  }

  function saveHandLevels(map){
    try{localStorage.setItem("katoonz_member_hand_levels_v61",JSON.stringify(map||{}))}catch(e){}
    if(typeof levelMap!=="undefined"){
      Object.keys(levelMap).forEach(k=>delete levelMap[k]);
      Object.assign(levelMap,map||{});
    }
  }

  function normalizeRemoteState(remoteState){
    if(!remoteState || typeof remoteState!=="object")return null;
    const s=clone(remoteState);

    if(!Array.isArray(s.members))s.members=[];
    if(!Array.isArray(s.today))s.today=[];
    if(!Array.isArray(s.courts))s.courts=[];
    if(!Array.isArray(s.history))s.history=[];
    if(!s.costs||typeof s.costs!=="object")
      s.costs={courtRate:120,courtCount:2,hours:2,shuttleRate:45,other:0};
    if(!s.plan||typeof s.plan!=="object")s.plan={items:[]};
    if(!Array.isArray(s.plan.items))s.plan.items=[];
    if(!s.ui||typeof s.ui!=="object")s.ui={fontSize:"md",pairingMode:"balanced"};

    s.courts=s.courts.map((c,i)=>{
      const x={...c};
      let slots=x.slots;
      if(!Array.isArray(slots)){
        const arr=[null,null,null,null];
        if(slots&&typeof slots==="object"){
          Object.keys(slots).forEach(k=>{
            const n=Number(k);
            if(Number.isInteger(n)&&n>=0&&n<4)arr[n]=slots[k]===0?null:slots[k];
          });
        }
        slots=arr;
      }
      x.slots=[0,1,2,3].map(j=>slots[j]===0?null:(slots[j]??null));
      if(!x.id)x.id=i+1;
      return x;
    });

    return s;
  }

  function writeLocalMirror(payload){
    try{
      localStorage.setItem(MIRROR_KEY,JSON.stringify(payload));
      // Also keep the core storage key current so app.js renders the latest
      // data immediately on the next refresh, before Firebase finishes loading.
      if(payload?.state) localStorage.setItem(CORE_KEY,JSON.stringify(payload.state));
      if(payload?.handLevels) saveHandLevels(payload.handLevels);
    }catch(e){console.warn("Local mirror failed",e)}
  }

  function readLocalMirror(){
    try{return JSON.parse(localStorage.getItem(MIRROR_KEY)||"null")}
    catch(e){return null}
  }

  function snapshotPayload(){
    return {
      version:Date.now(),
      updatedBy:deviceId(),
      state:clone(state),
      handLevels:loadHandLevels(),
      schema:"ktqm-v6.1.0"
    };
  }

  function applyPayload(payload,{renderNow=true}={}){
    if(!payload?.state)return false;
    const normalized=normalizeRemoteState(payload.state);
    if(!normalized)return false;

    applyingRemote=true;
    try{
      state=normalized;
      saveHandLevels(payload.handLevels||{});
      lastRemoteVersion=Math.max(lastRemoteVersion,Number(payload.version)||0);
      writeLocalMirror({
        version:Number(payload.version)||Date.now(),
        updatedBy:payload.updatedBy||"remote",
        state:normalized,
        handLevels:payload.handLevels||{},
        schema:payload.schema||"ktqm-v6.1.0"
      });
      if(renderNow && originalRender)originalRender();
    }finally{
      applyingRemote=false;
    }
    return true;
  }

  async function pushCloudNow(){
    if(!connected||!ready||!roomRef||applyingRemote||!navigator.onLine)return;
    status("กำลัง Sync…","syncing");
    const payload=snapshotPayload();

    // Mirror first: refresh can never lose the current screen even if network drops mid-save.
    writeLocalMirror(payload);

    try{
      await roomRef.child("data").set(payload);
      lastRemoteVersion=payload.version;
      status("Sync แล้ว · ออนไลน์","online");
    }catch(e){
      console.error(e);
      status("Cloud ขัดข้อง · สำเนาในเครื่องยังอยู่","offline");
    }
  }

  function queueCloudSave(){
    if(applyingRemote)return;

    // Always mirror immediately.
    const payload=snapshotPayload();
    writeLocalMirror(payload);

    if(cloudSaveTimer)clearTimeout(cloudSaveTimer);
    cloudSaveTimer=setTimeout(pushCloudNow,180);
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

    // Persist across refresh/browser reopen.
    localStorage.setItem(PIN_KEY,pin);
    OLD_PIN_KEYS.forEach(k=>localStorage.removeItem(k));

    const snap=await roomRef.child("data").once("value");
    const existing=snap.val();

    connected=true;
    ready=false;
    setConnectedUI(true,pin);

    if(existing?.state){
      applyPayload(existing);
    }else{
      // First room creation: use current state, which may itself have been restored
      // from the local mirror/core storage during boot.
      await roomRef.child("meta").set({
        createdAt:firebase.database.ServerValue.TIMESTAMP,
        schema:"ktqm-v6.1.0"
      });
    }

    roomRef.child("data").off();
    roomRef.child("data").on("value",snap2=>{
      const data=snap2.val();
      if(!data?.state)return;
      const version=Number(data.version)||0;

      // Ignore our own already-applied write.
      if(data.updatedBy===deviceId() && version<=lastRemoteVersion)return;
      if(version<lastRemoteVersion)return;

      applyPayload(data);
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
    localStorage.removeItem(PIN_KEY);
    OLD_PIN_KEYS.forEach(k=>localStorage.removeItem(k));
    setConnectedUI(false);
    status("ยังไม่ได้เชื่อมต่อ","offline");
    onlineGuard();
  }

  function restoreMirrorBeforeFirebase(){
    const mirror=readLocalMirror();
    if(mirror?.state){
      const normalized=normalizeRemoteState(mirror.state);
      if(normalized){
        try{
          state=normalized;
          saveHandLevels(mirror.handLevels||{});
          if(typeof render==="function")render();
        }catch(e){}
      }
    }
  }

  async function initFirebase(){
    try{
      // Restore last known state immediately. This fixes the "refresh -> 0 members" flash/data loss.
      restoreMirrorBeforeFirebase();

      // Online-first: prevent stale offline app shell.
      if("serviceWorker" in navigator){
        const regs=await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map(r=>r.unregister()));
      }
      if("caches" in window){
        const keys=await caches.keys();
        await Promise.all(keys.map(k=>caches.delete(k)));
      }

      if(!window.firebase || !window.KTQM_FIREBASE_CONFIG)
        throw new Error("Firebase libraries/config missing");

      if(!firebase.apps.length)firebase.initializeApp(window.KTQM_FIREBASE_CONFIG);
      auth=firebase.auth();
      db=firebase.database();

      await auth.signInAnonymously();

      originalSave=save;
      originalRender=render;

      // Replace core save with mirrored cloud save.
      save=function(){
        queueCloudSave();
      };

      const baseRender=render;
      render=function(){
        baseRender();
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
        status("Offline · แสดงสำเนาล่าสุด","offline");
        onlineGuard();
      });

      // Save mirror on lifecycle transitions.
      document.addEventListener("visibilitychange",()=>{
        if(document.visibilityState==="hidden" && typeof state!=="undefined"){
          writeLocalMirror(snapshotPayload());
        }
      });
      window.addEventListener("pagehide",()=>{
        if(typeof state!=="undefined")writeLocalMirror(snapshotPayload());
      });

      // Migrate prior PIN key if it exists.
      let pin=localStorage.getItem(PIN_KEY);
      if(!pin){
        for(const k of OLD_PIN_KEYS){
          const old=localStorage.getItem(k) || sessionStorage.getItem(k);
          if(old){pin=old;break}
        }
      }

      if(pin){
        if($("#pinSyncInput"))$("#pinSyncInput").value=pin;
        await joinPin(pin,{silent:true});
      }else{
        status("ออนไลน์ · ใส่ PIN 6 หลัก","offline");
        onlineGuard();
      }
    }catch(e){
      console.error(e);
      status("เชื่อม Firebase ไม่สำเร็จ · ใช้สำเนาล่าสุด","offline");
      onlineGuard();
    }
  }

  initFirebase();
})();
