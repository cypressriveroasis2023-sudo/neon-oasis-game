// View as IT / Service (James, 23 Dec 2026): the manager opens the real Tech Check, as a tech sees it, inside his own
// page. That second copy of the page keeps its own sign-in, so the test login in it never replaces his own.
//
// This runs before app.js and only in that second copy: the page was opened with ?viewas=it or ?viewas=service AND
// it sits in a frame of this same site. Anywhere else it does nothing at all.
(function () {
  var role = null;
  try { role = new URLSearchParams(location.search).get('viewas'); } catch (error) { return; }
  if (role !== 'it' && role !== 'service') return;
  var framed = false;
  try { framed = window.parent !== window && window.parent.location.origin === location.origin; } catch (error) { framed = false; }
  var library = window.supabase;
  if (!framed || !library || typeof library.createClient !== 'function') return;
  var make = library.createClient;
  var own = Object.create(library);
  Object.defineProperty(own, 'createClient', {enumerable: true, value: function (url, key, options) {
    var given = options || {};
    // Its own place for the sign-in, one per role, so IT and Service can both stay signed in on this device.
    return make(url, key, Object.assign({}, given, {auth: Object.assign({}, given.auth, {storageKey: 'cos-view-as-' + role})}));
  }});
  window.supabase = own;
  window.COS_VIEW_AS = role;
  // A test login looked at from the manager's phone never signs that phone up for the tech's alerts.
  ['Notification', 'PushManager'].forEach(function (name) {
    try { Object.defineProperty(window, name, {value: undefined, configurable: true, writable: true}); } catch (error) { /* left as it is */ }
  });
})();
