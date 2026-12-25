import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import CopticCross from './CopticCross';
import { useServiceInfo } from '../lib/service';

/**
 * الشريط العلوي للصفحات العامة (التعريفية والدخول): نفس شريط V4.0 الكحلي،
 * بلا سايدبار ولا أدوات حساب، والمحتوى في حاوية متمركزة.
 */
export default function PublicShell({
  children,
  nav,
}: {
  children: ReactNode;
  nav?: ReactNode;
}) {
  const service = useServiceInfo();
  return (
    <>
      <header className="appbar">
        <Link className="brand" to="/">
          <span className="cross">
            {service.logo ? (
              <img src={service.logo} alt="" className="brand-logo" />
            ) : (
              <CopticCross size={30} />
            )}
          </span>
          <span>
            <span className="brand-name">{service.systemName}</span>
            {service.name && <span className="brand-sub">{service.name}</span>}
          </span>
        </Link>
        <nav>{nav}</nav>
      </header>
      <main className="public-page">
        <div className="container container-inner">{children}</div>
      </main>
    </>
  );
}
