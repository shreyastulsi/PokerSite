import { useState } from 'react';
import { Share, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import type { GroupDetail, GroupMember } from '@poker/protocol';
import { ChatPanel } from '@/components/ChatPanel';
import { TableCard } from '@/components/TableCard';
import { Bust, Banner, Button, Card, Chip, ChipRow, Empty, Loading, Row, Screen, Section, Tag, Txt } from '@/components/ui';
import { api } from '@/lib/api';
import { useAction, useLoad } from '@/lib/hooks';
import { useStore } from '@/lib/store';
import { colors, space } from '@/theme';

type Tab = 'tables' | 'chat' | 'members' | 'about';

export default function GroupScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const myId = useStore((s) => s.me?.user.id);
  const group = useLoad(() => api<GroupDetail>('GET', `/groups/${id}`), [id]);
  const [tab, setTab] = useState<Tab>('tables');
  const action = useAction();
  const g = group.data;

  if (group.loading && !g) return <Screen title="Group" back><Loading /></Screen>;
  if (!g) return <Screen title="Group" back><Banner tone="negative" text={group.error ?? 'Group not found.'} /></Screen>;

  const isMember = g.myRole !== null;
  const canManage = g.myRole === 'owner' || g.myRole === 'admin';
  const join = () => action.run(async () => { await api('POST', `/groups/${g.id}/join`, {}); await group.reload(); });
  const leave = () => action.run(async () => { await api('POST', `/groups/${g.id}/leave`); router.back(); });
  const setRole = (m: GroupMember, role: 'admin' | 'member') => action.run(async () => { await api('POST', `/groups/${g.id}/members/${m.user.id}`, { role }); await group.reload(); });
  const remove = (m: GroupMember) => action.run(async () => { await api('DELETE', `/groups/${g.id}/members/${m.user.id}`); await group.reload(); });
  const invite = () => void Share.share({ message: `Join my poker group "${g.name}". Invite code: ${g.inviteCode}` }).catch(() => {});

  return (
    <Screen title={g.name} back scroll={tab !== 'chat'} padded={tab !== 'chat'}
      right={isMember && g.inviteCode ? <Button small kind="secondary" label="Invite" onPress={invite} /> : undefined}>
      <View style={tab === 'chat' ? { paddingHorizontal: space.lg } : undefined}>
        {action.error ? <Banner tone="negative" text={action.error} /> : null}
        {!isMember ? (
          <Card style={{ marginBottom: space.md }}>
            <Txt tone="dim">{g.description || 'A poker group.'}</Txt>
            <Txt variant="small" tone="dim" style={{ marginVertical: space.sm }}>{g.memberCount.toLocaleString('en-US')} members</Txt>
            {g.privacy === 'public'
              ? <Button testID="join-group" label="Join group" onPress={join} busy={action.busy} />
              : <Txt tone="dim">This group is private. Ask a member for an invite code.</Txt>}
          </Card>
        ) : (
          <ChipRow>
            {(['tables', 'chat', 'members', 'about'] as Tab[]).map((t) => (
              <Chip key={t} testID={`group-tab-${t}`} label={t[0]!.toUpperCase() + t.slice(1)} selected={tab === t} onPress={() => setTab(t)} />
            ))}
          </ChipRow>
        )}
      </View>

      {isMember && tab === 'tables' ? (
        <Section title="Tables" right={<Button small testID="group-new-table" label="Start a table" onPress={() => router.push(`/new-table?groupId=${g.id}`)} />}>
          {g.tables.length === 0 ? <Empty text="No tables running. Any member can start one." /> : null}
          {g.tables.map((t, index) => <TableCard key={t.id} table={t} live={isMember && index < 4} />)}
        </Section>
      ) : null}

      {isMember && tab === 'chat' ? <View style={{ flex: 1, marginTop: space.sm }}><ChatPanel channel={`group:${g.id}`} /></View> : null}

      {isMember && tab === 'members' ? (
        <Section title={`${g.memberCount.toLocaleString('en-US')} members`}>
          {g.members.map((m) => (
            <Row key={m.user.id} between style={{ paddingVertical: space.sm }}>
              <Row style={{ flex: 1 }}>
                <Bust user={m.user} size={40} dot={m.online ? colors.positive : undefined} />
                <View style={{ flex: 1 }}>
                  <Txt numberOfLines={1}>{m.user.displayName}</Txt>
                  <Txt variant="small" tone="dim">@{m.user.username}</Txt>
                </View>
              </Row>
              {m.role === 'owner' ? <Tag label="Owner" color={colors.owner} /> : null}
              {m.role === 'admin' ? <Tag label="Admin" color={colors.admin} /> : null}
              {g.myRole === 'owner' && m.role !== 'owner' ? (
                <Button small kind="ghost" label={m.role === 'admin' ? 'Make member' : 'Make admin'} onPress={() => setRole(m, m.role === 'admin' ? 'member' : 'admin')} />
              ) : null}
              {canManage && m.role === 'member' && m.user.id !== myId ? <Button small kind="ghost" label="Remove" onPress={() => remove(m)} /> : null}
            </Row>
          ))}
          {g.memberCount > g.members.length ? <Txt variant="small" tone="dim">Showing the first {g.members.length}.</Txt> : null}
        </Section>
      ) : null}

      {isMember && tab === 'about' ? (
        <>
          <Section title="About"><Txt tone="dim">{g.description || 'No description.'}</Txt></Section>
          <Section title="House rules"><Txt tone="dim">{g.rules || 'No house rules written yet.'}</Txt></Section>
          <Section title="Details">
            <Txt tone="dim">{g.privacy === 'public' ? 'Public: anyone can find and join.' : 'Private: invite code needed.'}</Txt>
            <Txt tone="dim">{g.handsPlayed.toLocaleString('en-US')} hands played · started {new Date(g.createdAt).toLocaleDateString()}</Txt>
            {g.inviteCode ? <Txt selectable style={{ marginTop: space.sm }}>Invite code: <Txt tone="accent" selectable>{g.inviteCode}</Txt></Txt> : null}
          </Section>
          {g.myRole !== 'owner' && !g.isDefault ? <Button kind="ghost" label="Leave group" onPress={leave} style={{ marginTop: space.xl }} /> : null}
        </>
      ) : null}
    </Screen>
  );
}
