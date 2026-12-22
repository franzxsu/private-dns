// The apps that can be blocked for a while. Ids and names match src/apps.js, and a test checks that they do.
export const GROUPS = {
  Social: [['tiktok', 'TikTok'], ['facebook', 'Facebook and Messenger'], ['instagram', 'Instagram and Threads'], ['x', 'X'], ['reddit', 'Reddit'], ['discord', 'Discord'], ['telegram', 'Telegram'], ['snapchat', 'Snapchat'], ['pinterest', 'Pinterest']],
  'Video and music': [['youtube', 'YouTube'], ['netflix', 'Netflix'], ['disney', 'Disney+'], ['crunchyroll', 'Crunchyroll'], ['twitch', 'Twitch'], ['spotify', 'Spotify']],
  Shopping: [['shopee', 'Shopee'], ['lazada', 'Lazada'], ['temu', 'Temu'], ['shein', 'Shein']],
  Games: [['hoyo', 'HoYoverse games'], ['mlbb', 'Mobile Legends'], ['roblox', 'Roblox'], ['riot', 'Riot games'], ['steam', 'Steam'], ['epic', 'Epic Games']],
};
const NAMES = new Map(Object.values(GROUPS).flat());
export const appName = (id) => NAMES.get(id) ?? id;
