import React from 'react';
import { Text } from 'react-native';
import { useServerStatus } from '../../../core/api/serverStatus';

/** Without the server, figures come from the records stored on this device, which can be only a part of them. */
export const OfflineNote = ({ estimatedLines = 0, needsServer }: { estimatedLines?: number; needsServer?: string }) =>
  useServerStatus((s) => s.reachable) ? null : (
    <Text style={{ padding: 10, marginBottom: 12, borderRadius: 8, fontSize: 12, backgroundColor: '#FEF3C7', color: '#92400E' }}>
      Server not reached. {needsServer ? `${needsServer} is only on the server.` : 'These figures count only the records saved on this device and may be incomplete.'}
      {estimatedLines > 0 && ` The cost of ${estimatedLines} sold line(s) is estimated from today's purchase price, because the bill is not on the server yet.`}
    </Text>
  );
