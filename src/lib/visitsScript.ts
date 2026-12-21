// The Visitors beacon (docs/visitors.md), added to the end of the Arrowsterr tag (/t/script.js). It does nothing
// unless the tag carries the site's key in data-site. With it, each page view, including a single-page app's moves,
// goes to /api/visits/<key>, with the time the page was in front when it's hidden or left, and a form filled on the
// page with an email in it names that day's visit. It sends nothing under Global Privacy Control or Do Not Track, or
// after Arrowsterr.consent(false), and sets no cookies. Same shape as Claritia's beacon in /f/embed.js.
//
// A form opts out with data-arrowsterr-ignore. Password fields are never read, and a form with one sends nothing.

export const VISITS = `;(function(){
var api=window.Arrowsterr=window.Arrowsterr||{};
api.consent=function(yes){try{if(yes)localStorage.removeItem("_aw_off");else localStorage.setItem("_aw_off","1")}catch(e){}api.off=!yes};
try{api.off=api.off||localStorage.getItem("_aw_off")==="1"}catch(e){}
var cs=document.currentScript;var el=cs&&cs.getAttribute("data-site")?cs:document.querySelector('script[data-site][src*="/t/script.js"]');
var K=el&&el.getAttribute("data-site");if(!K||!/^[0-9a-f]{32}$/.test(K)||window.__awv)return;
if(navigator.globalPrivacyControl||navigator.doNotTrack==="1"||window.doNotTrack==="1")return;window.__awv=1;
var B;try{B=new URL(el.src).origin}catch(e){return}var U=B+"/api/visits/"+K;
var send=function(o){if(api.off)return;var d=JSON.stringify(o);try{if(navigator.sendBeacon&&navigator.sendBeacon(U,new Blob([d],{type:"text/plain"})))return}catch(e){}try{fetch(U,{method:"POST",body:d,keepalive:true,credentials:"omit",headers:{"Content-Type":"text/plain"}})}catch(e){}};
var last="",on=document.visibilityState!=="hidden",since=Date.now(),acc=0;
var tick=function(){var t=Date.now();if(on)acc+=t-since;since=t};
var flush=function(){tick();if(acc>=1000)send({k:"time",ms:acc});acc=0};
var view=function(){var p=location.pathname;if(p===last)return;if(last)flush();last=p;var u=new URLSearchParams(location.search);
send({k:"view",p:p,r:document.referrer||null,us:u.get("utm_source"),um:u.get("utm_medium"),pd:u.get("gclid")||u.get("fbclid")||u.get("msclkid")||u.get("li_fat_id")?1:0})};
var val=function(f,sel){var x=f.querySelector(sel);return x&&typeof x.value==="string"?x.value.trim():""};
var EM=/^[^@\\s]+@[^@\\s]+\\.[a-z]{2,}$/i;
var fill=function(email,name){if(EM.test(email||""))send({k:"fill",e:String(email).slice(0,254),n:String(name||"").slice(0,120),p:location.pathname})};
document.addEventListener("submit",function(e){var f=e.target;if(!f||f.tagName!=="FORM"||f.closest("[data-arrowsterr-ignore]")||f.querySelector("input[type=password]"))return;
var email=val(f,"input[type=email]")||val(f,'input[autocomplete=email],input[name*=email i],input[id*=email i]');
var name=val(f,'input[autocomplete=name],input[name=name i],input[name=fullname i],input[name=full_name i],input[name=your-name i]')||[val(f,'input[autocomplete=given-name],input[name*=first i]'),val(f,'input[autocomplete=family-name],input[name*=last i]')].filter(Boolean).join(" ");
fill(email,name)},true);
window.addEventListener("message",function(e){var d=e.data;if(!d||d.type!=="hsFormCallback"||!/^onFormSubmit/.test(d.eventName||"")||!Array.isArray(d.data))return;
var g=function(n){for(var i=0;i<d.data.length;i++)if(d.data[i]&&d.data[i].name===n)return String(d.data[i].value||"");return""};
fill(g("email"),[g("firstname"),g("lastname")].filter(Boolean).join(" "))});
document.addEventListener("visibilitychange",function(){tick();on=document.visibilityState!=="hidden";if(!on)flush()});
window.addEventListener("pagehide",flush);
["pushState","replaceState"].forEach(function(m){var o=history[m];history[m]=function(){var r=o.apply(this,arguments);setTimeout(view,0);return r}});
window.addEventListener("popstate",function(){setTimeout(view,0)});view();
})();`;
