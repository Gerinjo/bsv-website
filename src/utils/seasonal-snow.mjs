export function createSeasonalSnow(target) {
  if (!target) return {setTheme() {}, destroy() {}};

  const doc = target.ownerDocument;
  const win = doc.defaultView;
  const motion = win.matchMedia('(prefers-reduced-motion: reduce)');
  let theme = 'football';

  target.classList.add('bsv-seasonal-snow');
  target.setAttribute('aria-hidden', 'true');

  const resize = () => target.style.setProperty('--snow-distance', `${target.clientHeight + 40}px`);
  const update = () => {
    const winter = theme === 'winter';
    const active = (winter || theme === 'christmas') && !motion.matches && !doc.hidden;
    target.hidden = !active;
    if (!active) {
      target.replaceChildren();
      return;
    }

    if (!target.childElementCount) {
      const flakes = doc.createDocumentFragment();
      const count = winter ? 44 : 28;
      const smallest = winter ? 3 : 2;
      const sizeVariants = winter ? 5 : 4;
      const lowestOpacity = winter ? .60 : .30;
      const opacityStep = winter ? .08 : .10;

      for (let i = 0; i < count; i++) {
        const flake = doc.createElement('span');
        const size = smallest + i % sizeVariants;
        const opacity = lowestOpacity + (i % 5) * opacityStep;
        const drift = (i % 2 ? 1 : -1) * (18 + i % 7 * 9);
        flake.className = 'bsv-snowflake';
        flake.style.cssText = `
          left: ${(i * 37.7) % 100}%;
          width: ${size}px;
          height: ${size}px;
          --snow-opacity: ${opacity};
          --snow-drift: ${drift}px;
          animation-duration: ${9 + i % 8 * 1.6}s;
          animation-delay: -${i * .91}s;
        `;
        flakes.append(flake);
      }
      target.append(flakes);
    }
    resize();
  };

  const observer = win.ResizeObserver ? new win.ResizeObserver(resize) : null;
  observer?.observe(target);
  motion.addEventListener('change', update);
  doc.addEventListener('visibilitychange', update);
  target.hidden = true;

  return {
    setTheme(value) {
      if (value !== theme) {
        theme = value;
        target.dataset.theme = value;
        target.replaceChildren();
      }
      update();
    },
    destroy() {
      motion.removeEventListener('change', update);
      doc.removeEventListener('visibilitychange', update);
      observer?.disconnect();
      target.replaceChildren();
      target.hidden = true;
    },
  };
}
