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
  /** بنود فرعية بتفتح تحت البند (شجرة الدارسون مثلًا) */
  children?: NavItem[];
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

  const isStudent = profile.role === 'student';
  const staff = !isStudent;
  const leadership = ['amin', 'priest'].includes(profile.role);

  // شجرة «الدارسون» — نفس ترتيب القايمة اللي بعتها صاحب الخدمة
  const studentsTree: NavItem[] = [
    { to: '/app/students', label: 'بيانات الدارسين', icon: 'users' },
    ...(profile.role !== 'student'
      ? [{ to: '/app/attendance', label: 'الحضور', icon: 'check' as const }]
      : []),
    ...(can.recordCoursework(profile.role)
      ? [{ to: '/app/coursework', label: 'أعمال السنة', icon: 'chart' as const }]
      : []),
    ...(profile.role !== 'student'
      ? [{ to: '/app/review', label: 'النوتة الروحية', icon: 'book' as const }]
      : []),
    ...(can.recordExams(profile.role) || profile.role === 'priest'
      ? [{ to: '/app/exams', label: 'الامتحانات', icon: 'clipboard' as const }]
      : []),
    ...(can.viewResults(profile.role)
      ? [{ to: '/app/result', label: 'أداء الترم', icon: 'chart' as const }]
      : []),
    ...(profile.role !== 'student'
      ? [{ to: '/app/followup', label: 'الأداء الأكاديمي والروحي', icon: 'target' as const }]
      : []),
    ...(can.viewResults(profile.role)
      ? [{ to: '/app/approvals', label: 'النتائج والحالات الاستثنائية', icon: 'target' as const }]
      : []),
    { to: '/app/schedule', label: 'جدول الامتحانات', icon: 'calendar' },
    ...(profile.role !== 'student' && profile.role !== 'developer'
      ? [{ to: '/app/makeup', label: 'امتحانات التخلفات', icon: 'refresh' as const }]
      : []),
    { to: '/app/assignments', label: 'التحضيرات والواجبات', icon: 'clipboard' },
    { to: '/app/competitions', label: 'مسابقات المنهج', icon: 'target' },
    ...(leadership
      ? [
          { to: '/app/attempts', label: 'المحاولات', icon: 'layers' as const },
          { to: '/app/graduation', label: 'التخرج', icon: 'cap' as const },
        ]
      : []),
    ...(['amin', 'assistant', 'priest', 'developer'].includes(profile.role)
      ? [{ to: '/app/leaves', label: 'التأجيل والانقطاع', icon: 'calendar' as const }]
      : []),
  ];

  // الخدام: السجل والأدوار والحسابات والدفعات
  const servantsTree: NavItem[] = [
    { to: '/app/servants', label: 'سجل الخدام', icon: 'users' },
    ...(profile.role === 'priest' || profile.role === 'developer'
      ? [{ to: '/app/roles', label: 'الأدوار والصلاحيات', icon: 'lock' as const }]
      : []),
    ...(can.manageAccounts(profile.role)
      ? [{ to: '/app/accounts', label: 'إدارة الحسابات', icon: 'user' as const }]
      : []),
    ...(['amin', 'priest', 'developer'].includes(profile.role)
      ? [{ to: '/app/batches', label: 'الدفعات والمجموعات', icon: 'layers' as const }]
      : []),
  ];

  // الاعتمادات والمهام
  const approvalsTree: NavItem[] = [
    ...(leadership
      ? [{ to: '/app/duties', label: 'التكليفات والتفويضات', icon: 'users' as const }]
      : []),
    ...(leadership
      ? [{ to: '/app/approvals', label: 'مركز الاعتماد', icon: 'target' as const }]
      : []),
    { to: '/app/corrections', label: 'مركز الطلبات', icon: 'inbox' },
    { to: '/app/notifications', label: 'الإشعارات', icon: 'bell' },
  ];

  // مركز التقارير
  const reportsTree: NavItem[] = [
    { to: '/app/reports', label: 'التقارير', icon: 'chart' },
    { to: '/app/archive', label: 'الأرشيف', icon: 'folder' },
    ...(['amin', 'priest', 'developer'].includes(profile.role)
      ? [{ to: '/app/import', label: 'استيراد البيانات', icon: 'folder' as const }]
      : []),
  ];

  // إعدادات النظام
  const settingsTree: NavItem[] = [
    { to: '/app/settings', label: 'الإعدادات', icon: 'settings' },
    { to: '/app/setup', label: 'تهيئة النظام', icon: 'layers' },
    ...(['priest', 'developer', 'amin'].includes(profile.role)
      ? [{ to: '/app/backup', label: 'النسخ الاحتياطي', icon: 'folder' as const }]
      : []),
    ...(can.reviewApplications(profile.role)
      ? [{ to: '/app/applications', label: 'طلبات الالتحاق', icon: 'inbox' as const }]
      : []),
  ];

  const studentTree: NavItem[] = [
    { to: '/app/my', label: 'ملفي الدراسي', icon: 'chart' },
    { to: '/app/my-attendance', label: 'حضوري', icon: 'check' },
    { to: '/app/path', label: 'المسار الدراسي', icon: 'layers' },
    { to: '/app/note', label: 'النوتة الروحية', icon: 'book' },
    { to: '/app/coursework', label: 'أعمال السنة', icon: 'chart' },
    { to: '/app/exams', label: 'درجاتي', icon: 'clipboard' },
    { to: '/app/result', label: 'النتيجة والأهلية', icon: 'chart' },
    { to: '/app/schedule', label: 'جدول امتحاناتي', icon: 'calendar' },
  ];

  const daily: NavItem[] = isStudent
    ? [
        { to: '/app', label: 'لوحة التحكم', icon: 'home', end: true },
        ...studentTree,
        { to: '/app/corrections', label: 'مركز الطلبات', icon: 'inbox' as const },
        { to: '/app/notifications', label: 'الإشعارات', icon: 'bell' as const },
        { to: '/app/account', label: 'الحساب والإعدادات', icon: 'user' as const },
        { to: '/app/help', label: 'مركز المساعدة', icon: 'search' as const },
      ]
    : [
        { to: '/app', label: 'لوحة التحكم', icon: 'home', end: true },
        ...(can.manageStudents(profile.role)
          ? [{ to: '/app/students', label: 'الدارسون', icon: 'users' as const, children: studentsTree }]
          : []),
        ...(can.editSettings(profile.role)
          ? [{ to: '/app/servants', label: 'الخدام', icon: 'users' as const, children: servantsTree }]
          : []),
        { to: '/app/duties', label: 'الاعتمادات والمهام', short: 'المهام', icon: 'users' as const, children: approvalsTree },
        ...(['amin', 'priest', 'developer'].includes(profile.role)
          ? [{ to: '/app/decisions', label: 'القرارات المطلوبة', short: 'القرارات', icon: 'clipboard' as const }]
          : []),
        ...(staff
          ? [{ to: '/app/reports', label: 'مركز التقارير', short: 'التقارير', icon: 'chart' as const, children: reportsTree }]
          : []),
        ...(can.editSettings(profile.role)
          ? [{ to: '/app/settings', label: 'إعدادات النظام', short: 'الإعدادات', icon: 'settings' as const, children: settingsTree }]
          : []),
        { to: '/app/account', label: 'الحساب والإعدادات', short: 'حسابي', icon: 'user' as const },
        { to: '/app/help', label: 'مركز المساعدة', short: 'مساعدة', icon: 'search' as const },
      ];

  // الإدارة بقت بنود فرعية جوه الشجرة، فالقسم السفلي بقى فاضي
  const admin: NavItem[] = [];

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
                <div key={item.to} className="nav-group">
                  <NavLink
                    to={item.to}
                    end={item.end}
                    className={({ isActive }) => `nav-item${isActive ? ' active' : ''}`}
                  >
                    <span className="icon" aria-hidden="true">
                      <Icon name={item.icon} size={17} />
                    </span>
                    {item.label}
                  </NavLink>
                  {item.children && item.children.length > 0 && (
                    <div className="nav-sub">
                      {item.children.map((child) => (
                        <NavLink
                          key={child.to}
                          to={child.to}
                          className={({ isActive }) => `nav-item nav-sub-item${isActive ? ' active' : ''}`}
                        >
                          <span className="icon" aria-hidden="true">
                            <Icon name={child.icon} size={15} />
                          </span>
                          {child.label}
                        </NavLink>
                      ))}
                    </div>
                  )}
                </div>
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
