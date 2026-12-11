import { router, useLocalSearchParams } from 'expo-router';
import type { GroupDetail, GroupSummary } from '@poker/protocol';
import { Banner, Button, Card, Loading, Screen, Txt } from '@/components/ui';
import { api } from '@/lib/api';
import { useAction, useLoad } from '@/lib/hooks';
import { useStore } from '@/lib/store';
import { space } from '@/theme';

/** Landing screen for an invite code or link. */
export default function Invite() {
  const { code } = useLocalSearchParams<{ code: string }>();
  const signedIn = useStore((s) => s.me !== null);
  const group = useLoad(() => api<GroupSummary>('GET', `/invites/${encodeURIComponent(code ?? '')}`), [code]);
  const action = useAction();
  const g = group.data;
  const join = () => action.run(async () => {
    if (!g) return;
    const joined = await api<GroupDetail>('POST', `/groups/${g.id}/join`, { inviteCode: code });
    router.replace(`/group/${joined.id}`);
  });
  return (
    <Screen title="Invitation" back>
      {group.loading ? <Loading /> : null}
      {group.error ? <Banner tone="negative" text={group.error} /> : null}
      {action.error ? <Banner tone="negative" text={action.error} /> : null}
      {g ? (
        <Card>
          <Txt variant="h2">{g.name}</Txt>
          <Txt tone="dim" style={{ marginVertical: space.sm }}>{g.description || 'A poker group.'}</Txt>
          <Txt variant="small" tone="dim" style={{ marginBottom: space.lg }}>{g.memberCount.toLocaleString('en-US')} members</Txt>
          {!signedIn
            ? <Button label="Create an account to join" onPress={() => router.push('/sign-in')} />
            : g.myRole
              ? <Button label="Open group" onPress={() => router.replace(`/group/${g.id}`)} />
              : <Button testID="accept-invite" label="Join group" onPress={join} busy={action.busy} />}
        </Card>
      ) : null}
    </Screen>
  );
}
