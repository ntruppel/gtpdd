// Sport toggles for stats.gtpdd.dog: shows the cards for every selected sport
(function () {
  var buttons = Array.prototype.slice.call(document.querySelectorAll('.filter'));
  var cards = Array.prototype.slice.call(document.querySelectorAll('.card'));
  var allButton = buttons.filter(function (b) { return b.dataset.filter === 'all'; })[0];
  var sportButtons = buttons.filter(function (b) { return b !== allButton; });

  // Start from the selection the page was built with (statsIndex.py's DEFAULT_SECTIONS)
  var selected = {};
  sportButtons.forEach(function (b) {
    if (b.getAttribute('aria-pressed') === 'true') selected[b.dataset.filter] = true;
  });

  function countSelected() {
    return sportButtons.filter(function (b) { return selected[b.dataset.filter]; }).length;
  }

  // Syncs the toggles and the cards to the current selection
  function render() {
    sportButtons.forEach(function (b) {
      b.setAttribute('aria-pressed', selected[b.dataset.filter] ? 'true' : 'false');
    });
    // 'All Sports' reads as pressed whenever every sport is selected
    if (allButton) allButton.setAttribute('aria-pressed', countSelected() === sportButtons.length ? 'true' : 'false');
    cards.forEach(function (c) { c.hidden = !selected[c.dataset.section]; });
  }

  // 'All Sports' selects every sport
  if (allButton) allButton.addEventListener('click', function () {
    sportButtons.forEach(function (b) { selected[b.dataset.filter] = true; });
    render();
  });

  // Box score cards open their graphic full size over the board instead of following the link
  var zoom = document.getElementById('zoom');
  if (zoom && zoom.showModal) {
    var zoomImg = zoom.querySelector('.zoom-img');
    cards.forEach(function (c) {
      if (!c.hasAttribute('data-zoom')) return;
      c.addEventListener('click', function (e) {
        e.preventDefault();
        zoomImg.src = c.getAttribute('href');
        zoomImg.alt = c.getAttribute('data-zoom');
        zoom.showModal();
      });
    });
    zoom.querySelector('.zoom-close').addEventListener('click', function () { zoom.close(); });
    // The dialog is only as big as the image, so a click on the dialog itself landed on the backdrop
    zoom.addEventListener('click', function (e) { if (e.target === zoom) zoom.close(); });
  }

  // A sport toggles on and off, but the last one selected stays on so the page is never empty
  sportButtons.forEach(function (b) {
    b.addEventListener('click', function () {
      var key = b.dataset.filter;
      if (selected[key] && countSelected() === 1) return;
      selected[key] = !selected[key];
      render();
    });
  });
})();
