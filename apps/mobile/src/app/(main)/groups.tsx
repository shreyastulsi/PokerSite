import { useState } from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';
import type { GroupSummary } from '@poker/protocol';
import { Banner, Button, Card, Empty, Input, Row, Screen, Section, Tag, Txt } from '@/components/ui';
import { api } from '@/lib/api';
import { useAction, useLoad } from '@/lib/hooks';
import { colors, space } from '@/theme';

function GroupCard(props: { group: GroupSummary }) {
  const g = props.group;
  return (
    <Card testID={`group-card-${g.id}`} onPress={() => router.push(`/group/${g.id}`)} style={{ marginBottom: space.sm }}>
      <Row between>
        <Txt variant="h3" numberOfLines={1} style={{ flex: 1 }}>{g.name}</Txt>
        {g.myRole === 'owner' ? <Tag label="Owner" color={colors.owner} /> : null}
        {g.myRole === 'admin' ? <Tag label="Admin" color={colors.admin} /> : null}
        {g.privacy === 'private' ? <Tag label="Private" /> : null}
      </Row>
      {g.description ? <Txt variant="small" tone="dim" numberOfLines={2} style={{ marginTop: space.xs }}>{g.description}</Txt> : null}
      <Txt variant="small" tone="dim" style={{ marginTop: space.xs }}>
        {g.memberCount.toLocaleString('en-US')} members · {g.liveTables} live {g.liveTables === 1 ? 'table' : 'tables'}
      </Txt>
    </Card>
  );
}

export default function Groups() {
  const groups = useLoad(() => api<{ mine: GroupSummary[]; discover: GroupSummary[] }>('GET', '/groups'), []);
  const [code, setCode] = useState('');
  const join = useAction();

  const joinByCode = () => join.run(async () => {
    const group = await api<GroupSummary>('GET', `/invites/${encodeURIComponent(code.trim())}`);
    router.push(`/invite/${encodeURIComponent(code.trim())}?groupId=${group.id}`);
  });

  return (
    <Screen title="Groups" right={<Button small testID="new-group" label="New group" onPress={() => router.push('/new-group')} />}>
      {groups.error ? <Banner tone="negative" text={groups.error} action={{ label: 'Retry', onPress: () => void groups.reload() }} /> : null}
      <Section title="Your groups">
        {groups.data?.mine.length === 0 ? <Empty text="You are not in a group yet." /> : null}
        {groups.data?.mine.map((g) => <GroupCard key={g.id} group={g} />)}
      </Section>

      <Section title="Have an invite code?">
        {join.error ? <Banner tone="negative" text={join.error} /> : null}
        <Row>
          <View style={{ flex: 1 }}>
            <Input value={code} onChangeText={setCode} placeholder="Invite code" autoCapitalize="characters" autoCorrect={false} />
          </View>
          <Button small label="Open" onPress={joinByCode} busy={join.busy} disabled={code.trim().length < 4} style={{ marginBottom: space.md }} />
        </Row>
      </Section>

      <Section title="Discover">
        {groups.data?.discover.length === 0 ? <Empty text="No other public groups yet." /> : null}
        {groups.data?.discover.map((g) => <GroupCard key={g.id} group={g} />)}
      </Section>
    </Screen>
  );
}
