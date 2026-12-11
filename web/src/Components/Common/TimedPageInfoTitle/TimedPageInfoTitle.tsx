import { InfoCircle } from 'react-bootstrap-icons';
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
} from 'react';
import './TimedPageInfoTitle.scss';

type PageInfoState = 'waiting' | 'expanded' | 'collapsed';

interface TimedPageInfoTitleProps {
  title: string;
  description: string;
  infoButtonLabel: string;
  titleClassName?: string;
}

export const TimedPageInfoTitle = ({
  title,
  description,
  infoButtonLabel,
  titleClassName = 'body-title',
}: TimedPageInfoTitleProps) => {
  const [pageInfoState, setPageInfoState] = useState<PageInfoState>('waiting');
  const [displayCycle, setDisplayCycle] = useState(0);
  const [expandedWidth, setExpandedWidth] = useState(245);
  const messageRef = useRef<HTMLSpanElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const infoRef = useRef<HTMLDivElement>(null);

  // The pill is as wide as its one line of text, but never wider than the room left
  // between the title and the right edge of the header. Without that ceiling a long
  // description runs out past the pill and off the page; with it the text is clipped
  // to an ellipsis instead, and stays readable through the button's tooltip and the
  // live region below.
  useLayoutEffect(() => {
    const measure = () => {
      if (!messageRef.current || !containerRef.current || !infoRef.current) return;
      const available =
        containerRef.current.clientWidth - infoRef.current.offsetLeft - 8;
      const wanted = Math.ceil(messageRef.current.scrollWidth) + 34;
      setExpandedWidth(Math.max(24, Math.min(wanted, available)));
    };

    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [description]);

  useEffect(() => {
    const delay = pageInfoState === 'waiting' ? 2000 : pageInfoState === 'expanded' ? 5000 : 0;
    if (delay === 0) return;

    const timer = window.setTimeout(() => {
      setPageInfoState(pageInfoState === 'waiting' ? 'expanded' : 'collapsed');
    }, delay);

    return () => window.clearTimeout(timer);
  }, [displayCycle, pageInfoState]);

  const togglePageInfo = () => {
    if (pageInfoState === 'expanded') {
      setPageInfoState('collapsed');
      return;
    }

    setPageInfoState('expanded');
    setDisplayCycle((current) => current + 1);
  };

  return (
    <div ref={containerRef} className={`${titleClassName} timed-page-info-title`}>
      <span>{title}</span>
      <div
        ref={infoRef}
        className={`timed-page-info timed-page-info--${pageInfoState}`}
        style={{
          '--timed-page-info-expanded-width': `${expandedWidth}px`,
        } as CSSProperties}
      >
        <span
          ref={messageRef}
          className="timed-page-info__message"
          aria-hidden="true"
          title={description}
        >
          {description}
        </span>
        <button
          type="button"
          className="timed-page-info__button"
          aria-label={infoButtonLabel}
          aria-expanded={pageInfoState === 'expanded'}
          onClick={togglePageInfo}
        >
          <InfoCircle />
        </button>
      </div>
      <span className="timed-page-info__announcement" aria-live="polite">
        {pageInfoState === 'expanded' ? description : ''}
      </span>
    </div>
  );
};
