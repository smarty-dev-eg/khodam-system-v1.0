import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth, can } from '../lib/auth';
import { ROLE_LABELS } from '../lib/types';
import CopticCross from './CopticCross';
import Icon, { type IconName } from './Icon';
import { listMyNotifications, markAllRead, type AppNotification } from '../lib/notifications';
import { useServiceInfo } from '../lib/service';

interface NavItem {
  to: string;
  label: string;
  /** الاسم المختصر في البار السفلي على الموبايل — السايدبار بيفضل بالاسم الكامل */
  short?: string;
  icon: IconName;
  end?: boolean;
}

/**
 * شِل التطبيق زي ما ورقة V4.0 بترسمه:
 * شريط علوي كحلي (الاسم ← الصفحة الرئيسية ← بحث ← أكونت ← جرس ← خروج)،
 * سايدبار بالتنقل اليومي فوق والإعدادات في الآخر، والحاوية على الجنب.
 */
export default function Layout() {
  const { profile, logout } = useAuth();
  const service = useServiceInfo();
  const navigate = useNavigate();
  const location = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);
  const [bellOpen, setBellOpen] = useState(false);
  const [q, setQ] = useState('');
  const [notifications, setNotifications] = useState<AppNotification[]>([]);

  // القائمة المنزلقى والجرس بيتقفلوا مع أي انتقال
  useEffect(() => {
    setMenuOpen(false);
    setBellOpen(false);
  }, [location.pathname]);

  // التنبيهات بتتقري مع كل دخول، وبتتحدّث لما الجرس يتفتح
  useEffect(() => {
    if (!profile) return;
    listMyNotifications(profile.uid, profile.role).then(setNotifications).catch(() => undefined);
  }, [profile?.uid, profile?.role, location.pathname]);

  // على الهاتف الشريط السفلي بياخد مساحة، فالكونتينر بيسيب مساحة تحته
  useEffect(() => {
    document.body.classList.add('has-mobile-nav');
    return () => document.body.classList.remove('has-mobile-nav');
  }, []);

  if (!profile) {
    return (
      <div className="container">
        <div className="empty-state-box">
          <div className="state-box-icon"><Icon name="alert" size={30} /></div>
          <h4>الحساب مش متسجل في النظام</h4>
          <p>
            حساب الدخول موجود، لكن مفيش مستند في مجموعة <code className="code-badge">users</code> بالدور
            بتاعه. كلّم أمين الخدمة أو الأب الكاهن.
          </p>
          <button className="btn btn-outline" onClick={() => logout().then(() => navigate('/login'))}>
            خروج
          </button>
        </div>
      </div>
    );
  }

  const daily: NavItem[] = [
    { to: '/app', label: 'الرئيسية', icon: 'home', end: true },
    ...(can.manageStudents(profile.role)
      ? [{ to: '/app/students', label: 'الدارسين', icon: 'users' as const }]
      : []),
    ...(['amin', 'priest', 'developer'].includes(profile.role)
      ? [{ to: '/app/batches', label: 'الدفعات والمجموعات', short: 'الدفعات', icon: 'layers' as const }]
      : []),
    ...(can.reviewApplications(profile.role)
      ? [{ to: '/app/applications', label: 'طلبات الالتحاق', icon: 'inbox' as const }]
      : []),
    ...(can.recordAttendance(profile.role)
      ? [{ to: '/app/attendance', label: 'حضور السبت', icon: 'check' as const },
        { to: '/app/followup', label: 'المتابعة', icon: 'target' as const }]
      : []),
    ...(profile.role === 'student'
      ? [
          { to: '/app/my', label: 'ملفي الدراسي', icon: 'chart' as const },
          { to: '/app/my-attendance', label: 'حضوري', icon: 'check' as const },
          { to: '/app/path', label: 'المسار الدراسي', icon: 'layers' as const },
          { to: '/app/note', label: 'النوتة الروحية', icon: 'book' as const },
        ]
      : []),
    ...(can.recordCoursework(profile.role) || profile.role === 'student'
      ? [{ to: '/app/coursework', label: 'أعمال السنة', icon: 'chart' as const }]
      : []),
    ...(can.recordExams(profile.role) || profile.role === 'priest'
      ? [{ to: '/app/exams', label: 'درجات الامتحانات', icon: 'clipboard' as const }]
      : []),
    ...(['servant', 'amin', 'assistant', 'priest', 'developer'].includes(profile.role)
      ? [{ to: '/app/makeup', label: 'امتحانات التخلفات', icon: 'refresh' as const }]
      : []),
    ...(can.viewResults(profile.role)
      ? [{ to: '/app/result', label: 'النتيجة والأهلية', icon: 'chart' as const }]
      : []),
    ...(profile.role !== 'student'
      ? [{ to: '/app/schedule', label: 'جدول الامتحانات', icon: 'calendar' as const }]
      : [{ to: '/app/schedule', label: 'جدول امتحاناتي', icon: 'calendar' as const }]),
    { to: '/app/corrections', label: 'مركز الطلبات', icon: 'inbox' as const },
    { to: '/app/notifications', label: 'الإشعارات', icon: 'bell' as const },
    ...(profile.role !== 'student'
      ? [{ to: '/app/account', label: 'حسابي وتكليفاتي', icon: 'user' as const }]
      : []),
    ...(['amin', 'priest'].includes(profile.role)
      ? [{ to: '/app/duties', label: 'التكليفات والتفويضات', icon: 'users' as const }]
      : []),
    ...(['amin', 'priest', 'developer'].includes(profile.role)
      ? [{ to: '/app/import', label: 'استيراد البيانات', icon: 'folder' as const }]
      : []),
    ...(['amin', 'priest'].includes(profile.role)
      ? [{ to: '/app/approvals', label: 'مركز الاعتماد', icon: 'target' as const }]
      : []),
    ...(profile.role !== 'student'
      ? [{ to: '/app/reports', label: 'التقارير', icon: 'chart' as const }]
      : []),
    ...(['amin', 'priest'].includes(profile.role)
      ? [{ to: '/app/attempts', label: 'المحاولات', icon: 'layers' as const }]
      : []),
    ...(['amin', 'priest'].includes(profile.role)
      ? [{ to: '/app/graduation', label: 'التخرج', icon: 'cap' as const }]
      : []),
    ...(['amin', 'assistant', 'priest', 'developer'].includes(profile.role)
      ? [{ to: '/app/leaves', label: 'التأجيل والانقطاع', icon: 'calendar' as const }]
      : []),
    { to: '/app/assignments', label: 'التحضيرات والواجبات', icon: 'clipboard' as const },
    { to: '/app/competitions', label: 'مسابقات المنهج', icon: 'target' as const },
    ...(profile.role !== 'student'
      ? [{ to: '/app/archive', label: 'الأرشيف', icon: 'folder' as const }]
      : []),
    ...(can.reviewNotes(profile.role)
      ? [{ to: '/app/review', label: 'مراجعة النوتة', icon: 'search' as const }]
      : []),
  ];

  const admin: NavItem[] = can.editSettings(profile.role)
    ? [
        ...(can.editSettings(profile.role)
          ? [{ to: '/app/servants', label: 'الخدام والمسؤولون', icon: 'users' as const }]
          : []),
        ...(profile.role === 'priest' || profile.role === 'developer'
          ? [{ to: '/app/roles', label: 'الأدوار والصلاحيات', icon: 'lock' as const }]
          : []),
        ...(can.manageAccounts(profile.role)
          ? [{ to: '/app/accounts', label: 'إدارة الحسابات', icon: 'user' as const }]
          : []),
        ...(['amin', 'priest', 'developer'].includes(profile.role)
          ? [{ to: '/app/decisions', label: 'سجل القرارات', icon: 'clipboard' as const }]
          : []),
        { to: '/app/setup', label: 'تهيئة النظام', icon: 'layers' as const },
        { to: '/app/backup', label: 'النسخ الاحتياطي', icon: 'folder' as const },
        { to: '/app/settings', label: 'الإعدادات', icon: 'settings' as const },
      ]
    : [];

  // شريط الموبايل ٥ عناصر بس: المسار الدراسي بيفضل في القايمة الجانبية عشان اللزق.
  const mobileItems = [...daily, ...admin].filter((i) => i.to !== '/app/path').slice(0, 5);
  const canSearch = can.manageStudents(profile.role);

  const search = (e: React.FormEvent) => {
    e.preventDefault();
    const term = q.trim();
    navigate(term ? `/app/students?q=${encodeURIComponent(term)}` : '/app/students');
    setQ('');
  };

  const initial = (profile.name || profile.email || '؟').trim().charAt(0);
  const unreadCount = notifications.filter((n) => !n.read).length;

  return (
    <>
      <header className="appbar">
        <button
          className="menu-toggle"
          aria-label="القائمة"
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen((v) => !v)}
        >
          <Icon name="menu" size={22} />
        </button>

        <div className="brand">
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
        </div>

        <nav id="mainNav">
          <button
            className={location.pathname === '/app' ? 'active' : ''}
            onClick={() => navigate('/app')}
          >
            الصفحة الرئيسية
          </button>
          {canSearch && (
            <button className="nav-ext" onClick={() => navigate('/app/students')}>
              الدارسين
            </button>
          )}
        </nav>

        <div className="header-user-tools">
          {canSearch && (
            <form className="quick-search-wrap" onSubmit={search} role="search">
              <span className="quick-search-ico" aria-hidden="true">
                <Icon name="search" size={16} />
              </span>
              <input
                className="quick-search-input"
                type="search"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="بحث في الدارسين…"
                aria-label="بحث في الدارسين"
              />
            </form>
          )}

          <div className="notif-bell-wrap">
            <button
              className="notif-bell-btn"
              aria-label={`التنبيهات (${unreadCount} غير مقروء)`}
              aria-expanded={bellOpen}
              onClick={() => setBellOpen((v) => !v)}
            >
              <Icon name="bell" size={18} />
              {unreadCount > 0 && <span className="notif-badge">{unreadCount}</span>}
            </button>
            {bellOpen && (
              <div className="notif-dropdown">
                <div className="notif-dropdown-header">
                  <strong>التنبيهات</strong>
                  <span className="chip">{unreadCount} جديد</span>
                </div>
                {notifications.length === 0 ? (
                  <div className="notif-item">
                    <div className="notif-item-msg">مفيش تنبيهات لسه.</div>
                  </div>
                ) : (
                  <>
                    {notifications.slice(0, 8).map((n) => (
                      <div className={`notif-item${n.read ? '' : ' unread'}`} key={n.id}>
                        <div className="notif-item-msg">
                          <b>{n.title}</b>
                          <div className="notif-item-body">{n.body}</div>
                          {n.link && (
                            <button
                              className="notif-link"
                              onClick={() => {
                                setBellOpen(false);
                                navigate(n.link!);
                              }}
                            >
                              افتح
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                    {unreadCount > 0 && (
                      <button
                        className="notif-mark-all"
                        onClick={() =>
                          markAllRead(notifications)
                            .then(() => setNotifications((prev) => prev.map((n) => ({ ...n, read: true }))))
                            .catch(() => undefined)
                        }
                      >
                        علّم الكل كمقروء
                      </button>
                    )}
                  </>
                )}
              </div>
            )}
          </div>

          {can.editSettings(profile.role) ? (
            <button className="user-role-pill" onClick={() => navigate('/app/settings')}>
              <span className="user-role-avatar" aria-hidden="true">
                {initial}
              </span>
              <span className="user-role-text">
                <strong>{profile.name || profile.email}</strong>
                <small>{ROLE_LABELS[profile.role]}</small>
              </span>
            </button>
          ) : (
            <div className="user-role-pill" style={{ cursor: 'default' }}>
              <span className="user-role-avatar" aria-hidden="true">
                {initial}
              </span>
              <span className="user-role-text">
                <strong>{profile.name || profile.email}</strong>
                <small>{ROLE_LABELS[profile.role]}</small>
              </span>
            </div>
          )}

          <button
            className="header-logout-btn"
            onClick={() => logout().then(() => navigate('/login'))}
          >
            <span className="header-logout-label">خروج</span>
            <span aria-hidden="true"><Icon name="power" size={16} /></span>
          </button>
        </div>
      </header>

      <div className="app-layout">
        <aside className={`sidebar${menuOpen ? ' open' : ''}`}>
          <nav>
            <div className="nav-section">
              <div className="nav-title">الخدمة</div>
              {daily.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  className={({ isActive }) => `nav-item${isActive ? ' active' : ''}`}
                >
                  <span className="icon" aria-hidden="true">
                    <Icon name={item.icon} size={17} />
                  </span>
                  {item.label}
                </NavLink>
              ))}
            </div>

            <div className="nav-gap" />

            {admin.length > 0 && (
              <div className="nav-section nav-section-bottom">
                <div className="nav-title">الإدارة</div>
                {admin.map((item) => (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    className={({ isActive }) => `nav-item${isActive ? ' active' : ''}`}
                  >
                    <span className="icon" aria-hidden="true">
                      <Icon name={item.icon} size={17} />
                    </span>
                    {item.label}
                  </NavLink>
                ))}
              </div>
            )}
          </nav>
        </aside>

        <main className="container">
          <Outlet />
        </main>
      </div>

      <nav className="mobile-bottom-nav" aria-label="تنقل سريع">
        {mobileItems.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end}
            className={({ isActive }) => `mobile-nav-btn${isActive ? ' active' : ''}`}
          >
            <span className="mobile-nav-icon" aria-hidden="true">
              <Icon name={item.icon} size={19} />
            </span>
            <span className="mobile-nav-label">{item.short ?? item.label}</span>
          </NavLink>
        ))}
      </nav>
    </>
  );
}
