(function () {
  var currentScript = document.currentScript || (function () {
    var scripts = document.getElementsByTagName('script');
    return scripts[scripts.length - 1];
  })();

  var baseOrigin = window.location.origin;
  try {
    if (currentScript && currentScript.src) {
      baseOrigin = new URL(currentScript.src).origin;
    }
  } catch (e) {
    // Fallback to current origin
  }

  var formMap = {
    'new-lead': '/forms/new-lead.html',
    buyer: '/forms/buyer.html',
    seller: '/forms/seller.html',
    investor: '/forms/investor.html',
    contact: '/forms/contact.html',
    documents: '/forms/documents.html'
  };

  var mounted = [];

  function mountContainer(el) {
    if (!el || el.getAttribute('data-proaction-mounted') === '1') return;
    var formKey = (el.getAttribute('data-proaction-form') || '').trim().toLowerCase();
    var targetPath = formMap[formKey];
    if (!targetPath) return;

    var params = new URLSearchParams();
    params.set('embed', '1');
    var propId = el.getAttribute('data-property-id');
    if (propId) params.set('propertyId', propId);
    if (el.getAttribute('data-bg') === 'transparent') params.set('bg', 'transparent');

    var iframe = document.createElement('iframe');
    iframe.src = baseOrigin + targetPath + '?' + params.toString();
    iframe.title = 'ProAction Properties — ' + formKey + ' form';
    iframe.style.width = '100%';
    iframe.style.minHeight = el.getAttribute('data-min-height') || '760px';
    iframe.style.border = '0';
    iframe.style.borderRadius = '14px';
    iframe.style.display = 'block';
    iframe.setAttribute('loading', 'lazy');

    el.innerHTML = '';
    el.appendChild(iframe);
    el.setAttribute('data-proaction-mounted', '1');
    mounted.push({ formKey: formKey, iframe: iframe });
  }

  function scanAndMount() {
    var nodes = document.querySelectorAll('[data-proaction-form]');
    for (var i = 0; i < nodes.length; i += 1) {
      mountContainer(nodes[i]);
    }
  }

  window.addEventListener('message', function (ev) {
    if (!ev.data || ev.data.type !== 'proaction-form-resize') return;
    for (var i = 0; i < mounted.length; i += 1) {
      var item = mounted[i];
      if (item.iframe.contentWindow === ev.source && ev.data.height) {
        item.iframe.style.height = Math.max(480, Number(ev.data.height) + 20) + 'px';
      }
    }
  });

  window.ProActionEmbed = { scan: scanAndMount, mount: mountContainer };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', scanAndMount);
  } else {
    scanAndMount();
  }
})();
