import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import Icon from '../components/Icon';
import { useAuth } from '../lib/auth';
import {
  listMyNotifications, markAllRead, markNotificationRead, type AppNotification,
} from '../lib/notifications';

/**
 * مركز الإشعارات (§16): تنبيهات المستخدم في مكان واحد حسب دوره.
 * التنبيه إما لصاحب حساب بعينه أو لدور كامل، والقواعد بتمنع قراءة تنبيه غيرك.
 */

const KIND_LABEL: Record<string, string> = {
  markRequest: 'طلب تعديل درجة',
  markDecision: 'قرار في طلب درجة',
  schedule: 'جدول امتحانات',
  term: 'نتيجة ترم',
  absence: 'غياب',
  result: 'نتيجة',
  noteReview: 'نوتة للمراجعة',
  duty: 'تكليف',
  assignmentReview: 'تسليم يحتاج تقييم',
};

export default function Notifications() {
  const { profile } = useAuth();
  const [rows, setRows] = useState<AppNotification[]>([]);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [kind, setKind] = useState('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!profile) return;
    setLoading(true);
    listMyNotifications(profile.uid, profile.role)
      .then(setRows)
      .catch((e) => setError((e as Error).message))
      .finally(() => setLoading(false));
  }, [profile?.uid, profile?.role]);

  const kinds = useMemo(() => Array.from(new Set(rows.map((r) => r.kind))), [rows]);
  const unread = rows.filter((r) => !r.read).length;
  const shown = rows.filter((r) => (!unreadOnly || !r.read) && (kind === 'all' || r.kind === kind));

  const markOne = async (n: AppNotification) => {
    if (n.read) return;
    await markNotificationRead(n.id).catch(() => undefined);
    setRows((prev) => prev.map((x) => (x.id === n.id ? { ...x, read: true } : x)));
  };

  return (
    <>
      <div className="page-head">
        <div>
          <h1>مركز الإشعارات</h1>
          <p className="sub">{rows.length} إشعار · {unread} غير مقروء</p>
        </div>
        {unread > 0 && (
          <button
            className="btn btn-outline"
            onClick={async () => {
              await markAllRead(rows).catch(() => undefined);
              setRows((prev) => prev.map((x) => ({ ...x, read: true })));
            }}
          >
            <Icon name="check" size={16} /> تعليم الكل كمقروء
          </button>
        )}
      </div>

      {error && <div className="danger-msg">{error}</div>}

      <div className="card">
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
          <button className={`btn btn-sm ${unreadOnly ? 'btn-primary' : 'btn-outline'}`} onClick={() => setUnreadOnly((v) => !v)}>
            غير المقروء ({unread})
          </button>
          <button className={`btn btn-sm ${kind === 'all' ? 'btn-primary' : 'btn-outline'}`} onClick={() => setKind('all')}>
            كل الأنواع
          </button>
          {kinds.map((k) => (
            <button key={k} className={`btn btn-sm ${kind === k ? 'btn-primary' : 'btn-outline'}`} onClick={() => setKind(k)}>
              {KIND_LABEL[k] ?? k}
            </button>
          ))}
        </div>

        {loading ? (
          <p className="card-note">بيتحمّل…</p>
        ) : shown.length ? (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>التنبيه</th><th>النوع</th><th>الحالة</th><th>إجراء</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((n) => (
                  <tr key={n.id}>
                    <td data-label="التنبيه">
                      <b>{n.title}</b>
                      <div className="footnote">{n.body}</div>
                    </td>
                    <td data-label="النوع">{KIND_LABEL[n.kind] ?? n.kind}</td>
                    <td data-label="الحالة">{n.read ? 'مقروء' : 'جديد'}</td>
                    <td data-label="إجراء">
                      {n.link && (
                        <Link className="btn btn-outline btn-sm" to={n.link} onClick={() => markOne(n)}>
                          افتح
                        </Link>
                      )}
                      {!n.read && (
                        <button className="btn btn-outline btn-sm" onClick={() => markOne(n)}>
                          مقروء
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="card-note">مفيش إشعارات في الفلتر ده.</p>
        )}
      </div>
    </>
  );
}
