// The Visitor ID script served at /t/i.js (docs/visitor-id.md). The main tracking script loads it, and the server
// only sends it to brands that turned Visitor ID on, so other sites never run it.
//
// What it does:
//   - Reads consent from the site's own consent tool (arrowsterr("consent", true), Cookiebot, OneTrust or Google
//     Consent Mode). The server needs a yes before it links visitors in the EU, the UK and Switzerland.
//   - With people on: when a form is sent, reads one field, the email, and nothing else. Passwords, card fields,
//     one-time codes and anything inside [data-arrowsterr-ignore] are never read. HubSpot's embedded forms report
//     their email through their own success message. Forms sent from a button with fetch need data-arrowsterr-form.
//   - arrowsterr("identify", { userId, email, iat, token }) for sign-ins, signed on the site's server.
// Nothing runs when the browser sends Global Privacy Control. Nothing is stored in the browser.

export function identifyScript(o: { people: boolean }): string {
  return `;(function(){
  if (window.__awId) return; window.__awId = 1;
  var me = document.querySelector('script[data-website-id][src*="/t/script.js"]'); if (!me) return;
  var website = me.getAttribute('data-website-id');
  var api = (me.getAttribute('data-host-url') || me.src.replace(/\\/script\\.js.*$/, '')) + '/api/identify';
  var people = ${o.people ? "true" : "false"};
  var q = (window.arrowsterr && window.arrowsterr.q) || [];
  if (navigator.globalPrivacyControl === true) { window.arrowsterr = function(){}; return; }
  var said = null;
  var consent = function(){
    if (said !== null) return said ? 'granted' : 'denied';
    var cb = window.Cookiebot; if (cb && cb.consent) return !cb.hasResponse ? 'unknown' : cb.consent.statistics ? 'granted' : 'denied';
    var ot = window.OnetrustActiveGroups;
    if (typeof ot === 'string') return (',' + ot + ',').indexOf(',C0002,') >= 0 ? 'granted' : 'denied';
    var dl = window.dataLayer, found = 'unknown';
    if (dl && typeof dl.length === 'number') for (var i = 0; i < dl.length; i++) {
      var e = dl[i];
      if (e && e[0] === 'consent' && (e[1] === 'default' || e[1] === 'update') && e[2] && e[2].analytics_storage) found = e[2].analytics_storage === 'granted' ? 'granted' : e[1] === 'update' ? 'denied' : 'unknown';
    }
    return found;
  };
  var post = function(body){
    body.website = website; body.hostname = location.hostname; body.path = location.pathname; body.title = document.title;
    body.language = navigator.language; body.screen = screen.width + 'x' + screen.height; body.consent = consent();
    try { fetch(api, { method: 'POST', body: JSON.stringify(body), keepalive: true, headers: { 'Content-Type': 'application/json' } }).catch(function(){}); } catch (x) {}
  };
  var told = false;
  var onConsent = function(){ if (!told && consent() === 'granted') { told = true; post({ kind: 'consent' }); } };
  ['CookiebotOnConsentReady', 'CookiebotOnAccept', 'OneTrustGroupsUpdated'].forEach(function(n){ window.addEventListener(n, onConsent); });
  if (window.dataLayer && typeof window.dataLayer.push === 'function') {
    var push = window.dataLayer.push;
    window.dataLayer.push = function(){ var r = push.apply(this, arguments); setTimeout(onConsent, 0); return r; };
  }
  onConsent();

  var EMAIL = /^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/, NAMED = /e-?mail/i;
  var never = function(el){
    var ac = (el.getAttribute('autocomplete') || '').toLowerCase();
    return el.type === 'password' || /^cc-|new-password|one-time-code/.test(ac) || !!el.closest('[data-arrowsterr-ignore]');
  };
  var labelled = function(el){
    var t = [el.getAttribute('aria-label') || '', el.placeholder || ''];
    if (el.labels) for (var i = 0; i < el.labels.length; i++) t.push(el.labels[i].textContent || '');
    return t.some(function(s){ return NAMED.test(s); });
  };
  // One field only, found in this order: type=email, autocomplete=email, a name or id with "email", a text field labelled email.
  var findEmail = function(root){
    var all = root.querySelectorAll('input'), list = [];
    for (var i = 0; i < all.length; i++) if (!never(all[i])) list.push(all[i]);
    var tries = [
      function(el){ return el.type === 'email'; },
      function(el){ return (el.getAttribute('autocomplete') || '').toLowerCase() === 'email'; },
      function(el){ return NAMED.test(el.name || '') || NAMED.test(el.id || ''); },
      function(el){ return el.type === 'text' && labelled(el); }
    ];
    for (var t = 0; t < tries.length; t++) for (var j = 0; j < list.length; j++) if (tries[t](list[j])) {
      var v = (list[j].value || '').trim(); return v.length <= 254 && EMAIL.test(v) ? v : '';
    }
    return '';
  };
  var formName = function(el){ return (el.getAttribute('data-arrowsterr-form') || el.getAttribute('aria-label') || el.id || el.getAttribute('name') || '').slice(0, 100); };
  window.__awFindEmail = findEmail;

  if (people) {
    document.addEventListener('submit', function(e){
      var f = e.target; if (!f || f.tagName !== 'FORM' || f.closest('[data-arrowsterr-ignore]')) return;
      var email = findEmail(f); if (email) post({ kind: 'form', email: email, form: formName(f) });
    }, true);
    document.addEventListener('click', function(e){
      var b = e.target && e.target.closest ? e.target.closest('[data-arrowsterr-form]') : null;
      if (!b || b.closest('form')) return;
      for (var root = b, i = 0; i < 5 && root; i++, root = root.parentElement) { var email = findEmail(root); if (email) return post({ kind: 'form', email: email, form: formName(b) }); }
    }, true);
    window.addEventListener('message', function(e){
      var d = e.data;
      if (!d || d.type !== 'hsFormCallback' || d.eventName !== 'onFormSubmitted' || !d.data) return;
      var vals = d.data.submissionValues || {}, email = vals.email || '';
      if (!email && Array.isArray(d.data.fields)) d.data.fields.forEach(function(f){ if (f && f.name === 'email') email = f.value; });
      if (typeof email === 'string' && EMAIL.test(email.trim())) post({ kind: 'form', email: email.trim(), form: 'HubSpot' });
    });
  }

  var run = function(cmd, arg){
    if (cmd === 'consent') { said = !!arg; onConsent(); }
    else if (cmd === 'identify' && people && arg && arg.email) post({ kind: 'identify', email: String(arg.email), userId: arg.userId == null ? '' : String(arg.userId), iat: arg.iat, token: arg.token });
  };
  window.arrowsterr = run;
  for (var k = 0; k < q.length; k++) run(q[k][0], q[k][1]);
})();`;
}

/** Loads /t/i.js from the main tracking script. The server answers with an empty file when Visitor ID is off. */
export const LOAD_IDENTIFY = `;(function(){
  var me = document.querySelector('script[data-website-id][src*="/t/script.js"]'); if (!me || window.__awIdLoad) return; window.__awIdLoad = 1;
  if (navigator.globalPrivacyControl === true) return;
  var s = document.createElement('script'); s.async = true;
  s.src = me.src.replace(/\\/script\\.js.*$/, '/i.js') + '?w=' + encodeURIComponent(me.getAttribute('data-website-id'));
  (document.head || document.documentElement).appendChild(s);
})();`;
