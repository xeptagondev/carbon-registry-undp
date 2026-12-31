// Hotjar session recording. Off unless VITE_APP_HOTJAR_ID is set at build time, so each
// deployment records to its own Hotjar site, or not at all.
export const initHotjar = (): void => {
  const id = String(import.meta.env.VITE_APP_HOTJAR_ID ?? '').trim();
  // Digits only: the id is put into a script URL.
  if (!/^\d+$/.test(id)) return;

  // Hotjar's standard loader: queue calls made before the script arrives, then load it.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const w = window as any;
  w.hj =
    w.hj ||
    function () {
      // eslint-disable-next-line prefer-rest-params
      (w.hj.q = w.hj.q || []).push(arguments);
    };
  w._hjSettings = { hjid: Number(id), hjsv: 6 };

  const script = document.createElement('script');
  script.async = true;
  script.src = `https://static.hotjar.com/c/hotjar-${id}.js?sv=6`;
  document.head.appendChild(script);
};
