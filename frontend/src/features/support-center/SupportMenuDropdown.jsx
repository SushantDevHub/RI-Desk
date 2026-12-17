import { useEffect, useRef, useState } from 'react';
import { useInRouterContext, useNavigate } from 'react-router-dom';
import './SupportMenuDropdown.css';

function TicketPlusIcon() {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M2 9a3 3 0 0 1 0 6v2a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-2a3 3 0 0 1 0-6V7a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2Z" />
      <path d="M9 12h6" />
      <path d="M12 9v6" />
    </svg>
  );
}

function RadioTowerIcon() {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M4.9 16.1C1 12.2 1 5.8 4.9 1.9" />
      <path d="M7.8 4.7a6.14 6.14 0 0 0-.8 7.5" />
      <circle cx="12" cy="9" r="2" />
      <path d="M16.2 4.8c2 2 2.26 5.11.8 7.47" />
      <path d="M19.1 1.9a9.96 9.96 0 0 1 0 14.1" />
      <path d="M9.5 18h5" />
      <path d="m8 22 4-11 4 11" />
    </svg>
  );
}

const SUPPORT_MENU_OPTIONS = [
  {
    key: 'raise',
    title: 'Raise Support Ticket',
    subtitle: 'Report a new issue',
    variantClass: 'is-raise',
    Icon: TicketPlusIcon,
  },
  {
    key: 'track',
    title: 'Track Live Ticket',
    subtitle: 'Check ticket progress',
    variantClass: 'is-track',
    Icon: RadioTowerIcon,
  },
];

function SupportMenuDropdownView({
  label = 'Support',
  onSelectOption,
  raisePath = '/raise-ticket',
  trackPath = '/support?tab=track',
  align = 'right',
  className = '',
  buttonClassName = '',
  navigateFn = null,
}) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef(null);
  const triggerRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;

    function handleOutsideInteraction(event) {
      if (containerRef.current && !containerRef.current.contains(event.target)) {
        setOpen(false);
      }
    }

    function handleKeyDown(event) {
      if (event.key === 'Escape') {
        setOpen(false);
        triggerRef.current?.focus();
      }
    }

    document.addEventListener('mousedown', handleOutsideInteraction);
    document.addEventListener('touchstart', handleOutsideInteraction, { passive: true });
    document.addEventListener('keydown', handleKeyDown);

    return () => {
      document.removeEventListener('mousedown', handleOutsideInteraction);
      document.removeEventListener('touchstart', handleOutsideInteraction);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  function handleOptionClick(optionKey) {
    const targetPath = optionKey === 'track' ? trackPath : raisePath;
    setOpen(false);

    if (typeof onSelectOption === 'function') {
      onSelectOption(optionKey, targetPath);
      return;
    }

    if (typeof navigateFn === 'function') {
      navigateFn(targetPath);
      return;
    }

    window.location.assign(targetPath);
  }

  return (
    <div
      ref={containerRef}
      className={`sc-menu-root ${align === 'left' ? 'is-align-left' : 'is-align-right'} ${className}`.trim()}
    >
      <button
        ref={triggerRef}
        type="button"
        className={`sc-menu-trigger ${open ? 'is-open' : ''} ${buttonClassName}`.trim()}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Toggle Support menu"
        onClick={() => setOpen((prev) => !prev)}
      >
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.1"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M3 18v-6a9 9 0 0 1 18 0v6" />
          <path d="M21 19a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3zM3 19a2 2 0 0 0 2 2h1a2 2 0 0 0 2-2v-3a2 2 0 0 0-2-2H3z" />
        </svg>
        <span>{label}</span>
        <svg
          className="sc-menu-chevron"
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.3"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <polyline points="6 9 12 15 18 9" />
        </svg>
      </button>

      <div
        className={`sc-menu-dropdown ${open ? 'is-open' : ''}`}
        role="menu"
        aria-label="Support options"
        aria-hidden={!open}
      >
        <div className="sc-menu-list">
          {SUPPORT_MENU_OPTIONS.map(({ key, title, subtitle, variantClass, Icon }) => (
            <button
              key={key}
              type="button"
              role="menuitem"
              tabIndex={open ? 0 : -1}
              className={`sc-menu-item ${variantClass}`}
              onClick={() => handleOptionClick(key)}
            >
              <span className="sc-menu-item-icon" aria-hidden="true">
                <Icon />
              </span>
              <span className="sc-menu-item-body">
                <span className="sc-menu-item-title">{title}</span>
                <span className="sc-menu-item-subtitle">{subtitle}</span>
              </span>
              <span className="sc-menu-item-arrow" aria-hidden="true">
                <svg
                  width="15"
                  height="15"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <polyline points="9 18 15 12 9 6" />
                </svg>
              </span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

function RouterBoundSupportMenu(props) {
  const navigate = useNavigate();
  return <SupportMenuDropdownView {...props} navigateFn={navigate} />;
}

/**
 * Reusable Support Dropdown Submenu.
 * Works inside React Router (RI-Desk Login / pages) AND standalone or inside
 * host apps such as Recharge Admin via `onSelectOption`.
 */
export default function SupportMenuDropdown(props) {
  const inRouter = useInRouterContext();
  if (inRouter) {
    return <RouterBoundSupportMenu {...props} />;
  }
  return <SupportMenuDropdownView {...props} />;
}
