import { ResortCover } from '@/components/IllustratedTable';
import { useState } from 'react';
import { router } from 'expo-router';
import type { GroupDetail, GroupPrivacy } from '@poker/protocol';
import { Banner, Button, Chip, ChipRow, Input, Screen, Txt } from '@/components/ui';
import { api } from '@/lib/api';
import { useAction } from '@/lib/hooks';
import { space } from '@/theme';

export default function NewGroup() {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [rules, setRules] = useState('');
  const [privacy, setPrivacy] = useState<GroupPrivacy>('private');
  const action = useAction();
  const create = () => action.run(async () => {
    const group = await api<GroupDetail>('POST', '/groups', { name: name.trim(), description: description.trim(), rules: rules.trim(), privacy });
    router.replace(`/group/${group.id}`);
  });
  return (
    <Screen title="New group" back>
      <ResortCover scene="clubs" />
      {action.error ? <Banner tone="negative" text={action.error} /> : null}
      <Input testID="group-name" label="Name" value={name} onChangeText={setName} maxLength={40} />
      <Input label="Description" value={description} onChangeText={setDescription} maxLength={200} multiline />
      <Input label="House rules (optional)" value={rules} onChangeText={setRules} maxLength={1000} multiline />
      <Txt variant="small" tone="dim" style={{ marginBottom: space.xs }}>Who can join</Txt>
      <ChipRow>
        <Chip label="Invite only" selected={privacy === 'private'} onPress={() => setPrivacy('private')} />
        <Chip label="Anyone" selected={privacy === 'public'} onPress={() => setPrivacy('public')} />
      </ChipRow>
      <Button testID="create-group" label="Create group" onPress={create} busy={action.busy} disabled={name.trim().length < 3} style={{ marginTop: space.xl }} />
    </Screen>
  );
}
