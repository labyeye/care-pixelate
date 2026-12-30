// Screens every signed-in person can use: notifications, announcements, support, trash (admins) and account security.
import React, { useState } from 'react';
import { Alert, Text, TextInput, TouchableOpacity, View } from 'react-native';
import {
  Bell,
  CheckCheck,
  LifeBuoy,
  LogOut,
  Megaphone,
  Plus,
  RotateCcw,
  Smartphone,
  Trash2,
} from 'lucide-react-native';
import { useAuth } from '../../contexts/AuthContext';
import { setToken } from '../../services/api';
import { api } from '../api';
import { Field, FormModal } from '../form';
import { confirm, fail, useLoad } from '../hooks';
import ListPage from '../ListPage';
import {
  Btn,
  C,
  Chip,
  fmtDate,
  fmtDateTime,
  HeaderBtn,
  Item,
  label,
  Pill,
  Row,
  Screen,
  ScrollBody,
  Section,
} from '../ui';

const ADMINS = ['super_admin', 'tenant_owner', 'hospital_admin'];
const opts = (a: string[]) => a.map(v => ({ value: v, label: label(v) }));
const titleStyle = { fontSize: 16, fontWeight: '800', color: C.black } as const;
const smallStyle = { fontSize: 12, color: C.muted, marginTop: 4 } as const;
const rowBetween = {
  flexDirection: 'row',
  justifyContent: 'space-between',
  gap: 8,
} as const;

/** Header bell with the unread count; opens the notifications list. */
export function BellBtn({ navigation }: any) {
  const { data } = useLoad(() => api.notifications.list(), []);
  const n = data?.unread ?? 0;
  return (
    <TouchableOpacity
      onPress={() => navigation.navigate('Notifications')}
      accessibilityRole="button"
      accessibilityLabel={
        n ? `Notifications, ${n} unread` : 'Notifications'
      }
      hitSlop={8}
      style={{ padding: 6 }}
    >
      <Bell size={22} color={C.black} />
      {n > 0 && (
        <View
          style={{
            position: 'absolute',
            top: 0,
            right: 0,
            minWidth: 18,
            paddingHorizontal: 3,
            borderRadius: 9,
            borderWidth: 1.5,
            borderColor: C.black,
            backgroundColor: C.secondary,
          }}
        >
          <Text
            style={{
              fontSize: 10,
              fontWeight: '800',
              color: C.white,
              textAlign: 'center',
            }}
          >
            {n > 9 ? '9+' : n}
          </Text>
        </View>
      )}
    </TouchableOpacity>
  );
}

// The server stores web paths; this is where each one lives in the app: [route, nested screen?].
const LINKS: Record<string, [string, { screen: string }?]> = {
  '/appointments': ['StaffTabs', { screen: 'Appointments' }],
  '/lab-orders': ['LabOrders'],
  '/announcements': ['Announcements'],
  '/support': ['Support'],
  '/my/appointments': ['AppointmentsTab'],
  '/my/prescriptions': ['RecordsTab', { screen: 'Prescriptions' }],
  '/my/lab-reports': ['RecordsTab', { screen: 'LabResults' }],
};

export function NotificationsScreen({ navigation }: any) {
  const [tick, setTick] = useState(0);
  const read = (id?: string) =>
    api.notifications
      .read(id)
      .then(() => setTick(t => t + 1))
      .catch(fail);
  return (
    <ListPage<any>
      title="Notifications"
      onBack={navigation.goBack}
      right={
        <HeaderBtn text="Read all" icon={CheckCheck} onPress={() => read()} />
      }
      load={async () => (await api.notifications.list()).items}
      reloadKey={tick}
      emptyIcon={Bell}
      emptyText="Nothing new. Bookings, reports and announcements show up here."
      renderItem={n => (
        <Item
          onPress={() => {
            if (!n.read) read(n._id);
            const to = LINKS[n.link];
            if (to) navigation.navigate(...to);
          }}
          style={n.read ? undefined : { backgroundColor: '#EEF4FF' }}
        >
          <Text style={titleStyle}>{n.title}</Text>
          {n.body ? (
            <Text style={{ fontSize: 13, color: C.black, marginTop: 2 }}>
              {n.body}
            </Text>
          ) : null}
          <Text style={smallStyle}>{fmtDateTime(n.createdAt)}</Text>
        </Item>
      )}
    />
  );
}

const AUDIENCE = [
  { value: 'staff', label: 'All staff' },
  { value: 'patients', label: 'Patients' },
  { value: 'everyone', label: 'Staff and patients' },
];
// Posting to chosen roles is on the web app only.
const POST_FIELDS: Field[] = [
  { key: 'title', label: 'Title', required: true },
  { key: 'content', label: 'Message', type: 'multiline', required: true },
  {
    key: 'audience',
    label: 'Who should see it',
    type: 'select',
    options: AUDIENCE,
    half: true,
  },
  {
    key: 'category',
    label: 'Category',
    type: 'select',
    options: opts(['general', 'policy', 'urgent', 'event', 'holiday']),
    half: true,
  },
  { key: 'expiryDate', label: 'Show until (optional)', type: 'date' },
  { key: 'pinned', label: 'Keep at the top', type: 'switch' },
  {
    key: 'acknowledgementRequired',
    label: 'Ask people to confirm they read it',
    type: 'switch',
  },
];

export function AnnouncementsScreen({ navigation }: any) {
  const { user } = useAuth();
  const admin = ADMINS.includes(user?.role ?? '');
  const [open, setOpen] = useState(false);
  const [tick, setTick] = useState(0);
  const reload = () => setTick(t => t + 1);
  return (
    <>
      <ListPage<any>
        title="Announcements"
        onBack={navigation.goBack}
        right={
          admin ? (
            <HeaderBtn text="New" icon={Plus} onPress={() => setOpen(true)} />
          ) : undefined
        }
        load={async () => {
          const rows = await api.announcements.list();
          // Seeing the list counts as reading, except for posts that ask for a confirmation.
          rows
            .filter(a => !a.read && !a.acknowledgementRequired)
            .forEach(a => api.announcements.read(a._id).catch(() => {}));
          return rows;
        }}
        reloadKey={tick}
        emptyIcon={Megaphone}
        emptyText="No announcements yet."
        renderItem={a => (
          <Item>
            <View style={rowBetween}>
              <Text style={[titleStyle, { flex: 1 }]}>{a.title}</Text>
              <Pill text={a.category} />
            </View>
            <Text style={{ fontSize: 14, color: C.black, marginTop: 6 }}>
              {a.content}
            </Text>
            <Text style={smallStyle}>
              {[
                a.pinned && 'Pinned',
                a.postedBy?.name,
                fmtDate(a.createdAt),
                admin && `Read by ${a.readCount ?? 0}`,
              ]
                .filter(Boolean)
                .join(' · ')}
            </Text>
            <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
              {a.acknowledgementRequired && !a.acknowledged && (
                <Chip
                  text="I have read this"
                  icon={CheckCheck}
                  color={C.primary}
                  onPress={() =>
                    api.announcements.read(a._id, true).then(reload).catch(fail)
                  }
                />
              )}
              {admin && (
                <Chip
                  text="Delete"
                  icon={Trash2}
                  color={C.danger}
                  onPress={() =>
                    confirm(
                      'Delete announcement',
                      `Delete "${a.title}"?`,
                      () =>
                        api.announcements.remove(a._id).then(reload).catch(fail),
                      'Delete',
                    )
                  }
                />
              )}
            </View>
          </Item>
        )}
      />
      <FormModal
        visible={open}
        title="New announcement"
        fields={POST_FIELDS}
        initial={{ audience: 'staff', category: 'general' }}
        submitLabel="Post"
        onClose={() => setOpen(false)}
        onSubmit={async v => {
          await api.announcements.create(v);
          setOpen(false);
          reload();
        }}
      />
    </>
  );
}

const TICKET_FIELDS: Field[] = [
  { key: 'subject', label: 'Subject', required: true },
  {
    key: 'issueType',
    label: 'Topic',
    type: 'select',
    options: opts([
      'patients',
      'appointments',
      'consultations',
      'lab',
      'pharmacy',
      'billing',
      'whatsapp',
      'reports',
      'login',
      'settings',
      'other',
    ]),
    half: true,
  },
  {
    key: 'priority',
    label: 'Priority',
    type: 'select',
    options: opts(['low', 'medium', 'high', 'critical']),
    half: true,
  },
  {
    key: 'description',
    label: 'What happened?',
    type: 'multiline',
    required: true,
    hint: "Please don't include patient names or reports.",
  },
];

export function SupportScreen({ navigation }: any) {
  const [open, setOpen] = useState(false);
  const [replyTo, setReplyTo] = useState<any>(null);
  const [expanded, setExpanded] = useState('');
  const [tick, setTick] = useState(0);
  const reload = () => setTick(t => t + 1);
  return (
    <>
      <ListPage<any>
        title="Support"
        subtitle="Ask the NestDoc team"
        onBack={navigation.goBack}
        right={
          <HeaderBtn text="Ask" icon={Plus} onPress={() => setOpen(true)} />
        }
        load={() => api.support.list()}
        reloadKey={tick}
        emptyIcon={LifeBuoy}
        emptyText="No tickets yet."
        renderItem={t => (
          <Item onPress={() => setExpanded(expanded === t._id ? '' : t._id)}>
            <View style={rowBetween}>
              <Text style={[titleStyle, { flex: 1 }]}>{t.subject}</Text>
              <Pill text={t.status} />
            </View>
            <Text style={smallStyle}>
              {t.ticketNumber} · {fmtDate(t.createdAt)} · {t.replies.length}{' '}
              {t.replies.length === 1 ? 'reply' : 'replies'}
            </Text>
            {expanded === t._id && (
              <View style={{ marginTop: 8, gap: 8 }}>
                <Text style={{ fontSize: 14, color: C.black }}>
                  {t.description}
                </Text>
                {t.replies.map((r: any) => (
                  <View
                    key={r._id}
                    style={{
                      borderWidth: 2,
                      borderRadius: 8,
                      borderColor: C.black,
                      padding: 8,
                      backgroundColor:
                        r.source === 'platform' ? '#EEF4FF' : C.white,
                    }}
                  >
                    <Text
                      style={{ fontSize: 12, fontWeight: '800', color: C.black }}
                    >
                      {r.authorName || 'Support'} · {fmtDateTime(r.createdAt)}
                    </Text>
                    <Text style={{ fontSize: 14, color: C.black }}>
                      {r.message}
                    </Text>
                  </View>
                ))}
                {t.status !== 'closed' && (
                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    <Chip
                      text="Reply"
                      color={C.primary}
                      onPress={() => setReplyTo(t)}
                    />
                    <Chip
                      text="Close ticket"
                      onPress={() =>
                        api.support.close(t._id).then(reload).catch(fail)
                      }
                    />
                  </View>
                )}
              </View>
            )}
          </Item>
        )}
      />
      <FormModal
        visible={open}
        title="Raise a ticket"
        fields={TICKET_FIELDS}
        initial={{ issueType: 'other', priority: 'medium' }}
        submitLabel="Send"
        onClose={() => setOpen(false)}
        onSubmit={async v => {
          await api.support.create(v);
          setOpen(false);
          reload();
        }}
      />
      <FormModal
        visible={!!replyTo}
        title="Reply"
        fields={[
          {
            key: 'message',
            label: 'Message',
            type: 'multiline',
            required: true,
          },
        ]}
        submitLabel="Send reply"
        onClose={() => setReplyTo(null)}
        onSubmit={async v => {
          await api.support.reply(replyTo._id, v.message);
          setReplyTo(null);
          reload();
        }}
      />
    </>
  );
}

const KIND: Record<string, string> = { LabOrder: 'Lab order', Clinic: 'Location' };

export function TrashScreen({ navigation }: any) {
  const { user } = useAuth();
  const isOwner = ['tenant_owner', 'super_admin'].includes(user?.role ?? '');
  const [tick, setTick] = useState(0);
  const reload = () => setTick(t => t + 1);
  return (
    <ListPage<any>
      title="Trash"
      subtitle="Deleted records you can bring back"
      onBack={navigation.goBack}
      load={() => api.trash.list()}
      reloadKey={tick}
      searchOn={t => [t.label, t.deletedByName]}
      searchPlaceholder="Name or who deleted it…"
      emptyIcon={Trash2}
      emptyText="Trash is empty."
      renderItem={t => (
        <Item>
          <Text style={titleStyle}>{t.label || '—'}</Text>
          <Text style={smallStyle}>
            {KIND[t.modelName] ?? t.modelName} · {t.deletedByName || '—'} ·{' '}
            {fmtDateTime(t.createdAt)}
          </Text>
          <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
            <Chip
              text="Restore"
              icon={RotateCcw}
              color={C.primary}
              onPress={() => api.trash.restore(t._id).then(reload).catch(fail)}
            />
            {isOwner && (
              <Chip
                text="Delete for good"
                icon={Trash2}
                color={C.danger}
                onPress={() =>
                  confirm(
                    'Delete for good',
                    `Delete ${t.label}? This cannot be undone.`,
                    () => api.trash.purge(t._id).then(reload).catch(fail),
                    'Delete',
                  )
                }
              />
            )}
          </View>
        </Item>
      )}
    />
  );
}

const PW_FIELDS: Field[] = [
  {
    key: 'currentPassword',
    label: 'Current password',
    type: 'password',
    required: true,
  },
  {
    key: 'newPassword',
    label: 'New password',
    type: 'password',
    required: true,
    hint: 'At least 8 characters with uppercase, lowercase and a number',
  },
  {
    key: 'again',
    label: 'Repeat new password',
    type: 'password',
    required: true,
    validate: (v, all) =>
      v !== all.newPassword ? "The two passwords don't match" : undefined,
  },
];

export function SecurityScreen({ navigation }: any) {
  const { user, logout, reloadMe } = useAuth();
  const { data, loading, refreshing, refresh, reload } = useLoad(
    () => api.security.sessions(),
    [],
  );
  const [pw, setPw] = useState(false);
  const [secret, setSecret] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);

  const act = async (fn: () => Promise<unknown>, done: string) => {
    setBusy(true);
    try {
      await fn();
      setSecret('');
      setCode('');
      await reloadMe();
      Alert.alert(done);
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };
  const codeInput = (
    <TextInput
      value={code}
      onChangeText={v => setCode(v.replace(/\D/g, '').slice(0, 6))}
      keyboardType="number-pad"
      placeholder="6-digit code"
      placeholderTextColor={C.muted}
      accessibilityLabel="6-digit code"
      style={{
        borderWidth: 2,
        borderColor: C.black,
        borderRadius: 8,
        padding: 10,
        fontSize: 16,
        color: C.black,
        marginVertical: 10,
      }}
    />
  );

  return (
    <Screen title="Security" onBack={navigation.goBack} loading={loading && !data}>
      <ScrollBody refreshing={refreshing} onRefresh={refresh}>
        <Section
          title="Signed-in devices"
          sub="Sign out anything you don't recognise"
        >
          {(data ?? []).map(d => (
            <Row
              key={d._id}
              k={`${d.deviceName}${d.ip ? `\n${d.ip}` : ''}`}
              v={
                d.current ? (
                  'This device'
                ) : (
                  <Chip
                    text="Sign out"
                    icon={LogOut}
                    color={C.danger}
                    onPress={() =>
                      confirm(
                        'Sign out device',
                        `Sign out ${d.deviceName}?`,
                        () =>
                          api.security
                            .removeSession(d._id)
                            .then(() => reload())
                            .catch(fail),
                        'Sign out',
                      )
                    }
                  />
                )
              }
            />
          ))}
          <Btn
            text="Sign out everywhere"
            icon={Smartphone}
            kind="danger"
            style={{ marginTop: 10 }}
            onPress={() =>
              confirm(
                'Sign out everywhere',
                'Every device, including this one, will be signed out.',
                () =>
                  api.security
                    .logoutAll()
                    .then(() => logout())
                    .catch(fail),
                'Sign out',
              )
            }
          />
        </Section>

        <Section
          title="Authenticator app"
          sub={
            user?.totpEnabled
              ? 'On. A code is asked at every password sign-in.'
              : 'Add a second step to your password sign-in'
          }
        >
          {user?.totpEnabled ? (
            <>
              {codeInput}
              <Btn
                text="Turn off"
                kind="secondary"
                loading={busy}
                disabled={code.length < 6}
                onPress={() =>
                  act(() => api.security.totpDisable(code), 'Authenticator off')
                }
              />
            </>
          ) : secret ? (
            <>
              <Text style={{ fontSize: 13, color: C.black }}>
                Add this key in your authenticator app, then enter the code it
                shows:
              </Text>
              <Text
                selectable
                style={{ fontSize: 16, fontWeight: '800', color: C.primary, marginTop: 6 }}
              >
                {secret}
              </Text>
              {codeInput}
              <Btn
                text="Turn on"
                loading={busy}
                disabled={code.length < 6}
                onPress={() =>
                  act(() => api.security.totpVerify(code), 'Authenticator on')
                }
              />
            </>
          ) : (
            <Btn
              text="Set up"
              onPress={() =>
                api.security
                  .totpSetup()
                  .then(r => setSecret(r.secret))
                  .catch(fail)
              }
            />
          )}
        </Section>

        <Section title="Password">
          <Btn
            text="Change password"
            kind="secondary"
            onPress={() => setPw(true)}
          />
        </Section>
      </ScrollBody>
      <FormModal
        visible={pw}
        title="Change password"
        fields={PW_FIELDS}
        submitLabel="Change password"
        onClose={() => setPw(false)}
        onSubmit={async v => {
          const r = await api.security.changePassword(
            v.currentPassword,
            v.newPassword,
          );
          await setToken(r.token); // the old token died with the old password
          setPw(false);
          reload();
          Alert.alert('Password changed', 'Your other devices were signed out.');
        }}
      />
    </Screen>
  );
}
