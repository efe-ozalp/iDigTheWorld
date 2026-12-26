import { useEffect, useRef, useState, type ReactNode } from 'react';
import { t } from '../i18n';
import Credits from './Credits';
import Privacy from './Privacy';

/**
 * The two small links at the foot of the globe view, and the pages they open.
 * Each page has an address of its own (/#credits and /#privacy), so it can be
 * linked to, and the browser's Back button closes it.
 */
const PAGES = { credits: Credits, privacy: Privacy } as const;
type PageName = keyof typeof PAGES;

const pageInAddress = (): PageName | null => {
  const name = window.location.hash.slice(1);
  return name in PAGES ? (name as PageName) : null;
};

export default function Colophon({ hidden = false }: { hidden?: boolean }) {
  const [open, setOpen] = useState<PageName | null>(pageInAddress);
  useEffect(() => {
    const follow = () => setOpen(pageInAddress());
    window.addEventListener('hashchange', follow);
    return () => window.removeEventListener('hashchange', follow);
  }, []);

  // Following a link to a part of the page takes the focus with it, so it is given back by hand.
  const links = useRef<HTMLElement>(null);
  const opened = useRef<PageName | null>(null);
  useEffect(() => {
    if (!open && opened.current) links.current?.querySelector<HTMLAnchorElement>(`[href="#${opened.current}"]`)?.focus();
    opened.current = open;
  }, [open]);

  const close = () => {
    window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search);
    setOpen(null);
  };
  const Page = open && PAGES[open];

  return (
    <>
      {!hidden && (
        <nav ref={links} className="colophon-links" aria-label={t('common.pages')}>
          <a href="#credits">{t('common.credits')}</a>
          <a href="#privacy">{t('common.privacy')}</a>
        </nav>
      )}
      {Page && open && (
        <Leaf key={open} title={t(`common.${open}.title`)} onClose={close}>
          <Page />
        </Leaf>
      )}
    </>
  );
}

/** A page laid over the globe. The browser keeps the focus inside it and gives it back afterwards. */
function Leaf({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    if (!dialog.open) dialog.showModal();
    return () => dialog.close();
  }, []);

  return (
    <dialog
      ref={ref}
      className="leaf"
      aria-labelledby="leaf-title"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      // A click that lands on the dialog itself is a click on the shade around the page.
      onClick={(event) => event.target === event.currentTarget && onClose()}
    >
      <article className="leaf__page">
        <header className="leaf__head">
          <h2 id="leaf-title">{title}</h2>
          <button type="button" className="btn" onClick={onClose}>
            {t('common.close')}
          </button>
        </header>
        {children}
      </article>
    </dialog>
  );
}
