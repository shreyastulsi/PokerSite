import { useState } from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';
import type { Friend } from '@poker/protocol';
import { Avatar, Banner, Button, Empty, Input, Row, Screen, Section, Txt } from '@/components/ui';
import { api } from '@/lib/api';
import { useAction, useLoad } from '@/lib/hooks';
import { colors, space } from '@/theme';

export default function Friends() {
  const friends = useLoad(() => api<Friend[]>('GET', '/friends'), []);
  const [username, setUsername] = useState('');
  const action = useAction();
  const add = () => action.run(async () => { await api('POST', '/friends', { username: username.trim().replace(/^@/, '') }); setUsername(''); await friends.reload(); });
  const accept = (f: Friend) => action.run(async () => { await api('POST', `/friends/${f.user.id}/accept`); await friends.reload(); });
  const remove = (f: Friend) => action.run(async () => { await api('DELETE', `/friends/${f.user.id}`); await friends.reload(); });
  const list = friends.data ?? [];
  const incoming = list.filter((f) => f.state === 'incoming');
  const current = list.filter((f) => f.state === 'friends');
  const outgoing = list.filter((f) => f.state === 'outgoing');

  const row = (f: Friend, right: React.ReactNode) => (
    <Row key={f.user.id} between style={{ paddingVertical: space.sm }}>
      <Row style={{ flex: 1 }}>
        <Avatar user={f.user} size={40} ring={f.online ? colors.positive : undefined} />
        <View style={{ flex: 1 }}>
          <Txt numberOfLines={1}>{f.user.displayName}</Txt>
          <Txt variant="small" tone={f.playingTableId ? 'positive' : 'dim'}>{f.playingTableId ? 'At a table' : f.online ? 'Online' : `@${f.user.username}`}</Txt>
        </View>
      </Row>
      {right}
    </Row>
  );

  return (
    <Screen title="Friends" back>
      {action.error ? <Banner tone="negative" text={action.error} /> : null}
      <Row>
        <View style={{ flex: 1 }}><Input testID="friend-username" value={username} onChangeText={setUsername} placeholder="Add by username" autoCapitalize="none" autoCorrect={false} /></View>
        <Button testID="friend-add" small label="Add" onPress={add} busy={action.busy} disabled={username.trim().length < 3} style={{ marginBottom: space.md }} />
      </Row>
      {incoming.length > 0 ? (
        <Section title="Requests">
          {incoming.map((f) => row(f, <Row><Button small label="Accept" onPress={() => accept(f)} /><Button small kind="ghost" label="Decline" onPress={() => remove(f)} /></Row>))}
        </Section>
      ) : null}
      <Section title="Friends">
        {current.length === 0 ? <Empty text="No friends yet. Add someone by their username." /> : null}
        {current.map((f) => row(f, (
          <Row>
            {f.playingTableId ? <Button small label="Join" onPress={() => router.push(`/table/${f.playingTableId}`)} /> : null}
            <Button small kind="secondary" label="Message" onPress={() => router.push(`/dm/${f.user.id}?name=${encodeURIComponent(f.user.displayName)}`)} />
          </Row>
        )))}
      </Section>
      {outgoing.length > 0 ? (
        <Section title="Sent">
          {outgoing.map((f) => row(f, <Button small kind="ghost" label="Cancel" onPress={() => remove(f)} />))}
        </Section>
      ) : null}
    </Screen>
  );
}
