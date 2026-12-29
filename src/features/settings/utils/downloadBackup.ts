import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { apiClient } from '../../../core/api/api-client';
import { API_ENDPOINTS } from '../../../core/api/api-urls';
import { getLocalDateString } from '../../../shared/utils/dateUtils';

/** A large shop needs some minutes */
const TIMEOUT = 30 * 60 * 1000;

/** Saves the whole database of the server as a file on this device. Gives back the name of the file. */
export async function downloadBackup(): Promise<string> {
  const fileName = `billing-backup-${getLocalDateString()}.sql.gz`;
  if (Platform.OS === 'web') {
    const res = await apiClient.get(API_ENDPOINTS.SETTINGS.BACKUP, { responseType: 'blob', timeout: TIMEOUT });
    const url = URL.createObjectURL(res.data);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      a.remove();
      URL.revokeObjectURL(url);
    }, 1000);
    return fileName;
  }
  const RNFS = (await import('react-native-fs')).default;
  const RNShare = (await import('react-native-share')).default;
  // This request makes the login fresh when it has run out; the download below cannot do that
  await apiClient.get(API_ENDPOINTS.SETTINGS.BASE);
  const path = `${RNFS.CachesDirectoryPath}/${fileName}`;
  const { statusCode } = await RNFS.downloadFile({
    fromUrl: `${apiClient.defaults.baseURL}${API_ENDPOINTS.SETTINGS.BACKUP}`,
    toFile: path,
    headers: { Authorization: `Bearer ${await AsyncStorage.getItem('accessToken')}` },
    readTimeout: TIMEOUT,
  }).promise;
  if (statusCode !== 200) throw new Error('The backup was not made. Try again.');
  await RNShare.open({ url: Platform.OS === 'android' ? `file://${path}` : path, type: 'application/gzip', filename: fileName, failOnCancel: false });
  return fileName;
}
