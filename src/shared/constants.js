export const VIDEO_EXTENSIONS = [
  'mp4', 'webm', 'mov', 'mkv', 'avi', 'flv', 'ogv', 'm4v', '3gp', '3g2', 'wmv', 'mpg', 'mpeg', 'f4v'
];

export const AUDIO_EXTENSIONS = [
  'mp3', 'm4a', 'aac', 'ogg', 'oga', 'opus', 'wav', 'flac', 'weba', 'wma'
];

export const STREAM_EXTENSIONS = ['m3u8', 'mpd'];

export const IGNORE_SEGMENT_EXTENSIONS = ['ts', 'm4s', 'cmfv', 'cmfa', 'cmft', 'vtt', 'webvtt', 'srt'];

export const VIDEO_MIME_PREFIXES = ['video/'];
export const AUDIO_MIME_PREFIXES = ['audio/'];
export const HLS_MIME_TYPES = [
  'application/vnd.apple.mpegurl',
  'application/x-mpegurl',
  'audio/mpegurl',
  'audio/x-mpegurl',
  'application/mpegurl'
];
export const DASH_MIME_TYPES = ['application/dash+xml'];

export const IGNORE_MIME_TYPES = [
  'video/mp2t',
  'video/iso.segment',
  'audio/iso.segment',
  'text/vtt',
  'image/'
];

export const RESTRICTED_HOSTS = [
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'youtu.be',
  'music.youtube.com',
  'netflix.com',
  'www.netflix.com',
  'disneyplus.com',
  'www.disneyplus.com',
  'hulu.com',
  'www.hulu.com',
  'primevideo.com',
  'www.primevideo.com'
];

export const DRM_MARKERS = [
  'urn:uuid:edef8ba9-79d6-4ace-a3c8-27dcd51d21ed', // Widevine
  'urn:uuid:9a04f079-9840-4286-ab92-e65be0885f95', // PlayReady
  'urn:uuid:94ce86fb-07ff-4f43-adb8-93d2fa968ca2', // FairPlay
  'com.apple.streamingkeydelivery',
  'com.microsoft.playready',
  'com.widevine'
];

export const DEFAULT_SETTINGS = {
  theme: 'auto', // 'auto' | 'light' | 'dark'
  concurrency: 6, // parallel segments / range chunks
  hlsOutputFormat: 'mp4', // 'mp4' (remuxed with mux.js) | 'ts'
  filenameTemplate: '{title}_{quality}',
  downloadSubfolder: '', // relative subfolder inside browser Downloads folder (e.g. 'VidPull/Movies')
  askSaveLocation: false, // if true, opens Save As dialog on every download
  minFileSizeBytes: 10 * 1024, // ignore tiny tracking clips < 10KB (if size known)
  autoDetect: true,
  useParallelForDirect: true,
  parallelMinSizeBytes: 5 * 1024 * 1024, // use parallel range downloader for >= 5MB direct files
  showNotifications: true,
  maxHistoryItems: 200
};

export const STORAGE_KEYS = {
  SETTINGS: 'vidpull_settings',
  HISTORY: 'vidpull_history',
  TAB_MEDIA_PREFIX: 'vidpull_tab_',
  ACTIVE_TASKS: 'vidpull_active_tasks',
  RECORDINGS: 'vidpull_recordings'
};

export const MSG = {
  // Content -> Background
  DOM_MEDIA_FOUND: 'DOM_MEDIA_FOUND',
  PAGE_RECORDING_STATE: 'PAGE_RECORDING_STATE',
  PAGE_RECORDING_SAVE: 'PAGE_RECORDING_SAVE',

  // Popup/Dashboard -> Background
  GET_TAB_MEDIA: 'GET_TAB_MEDIA',
  CLEAR_TAB_MEDIA: 'CLEAR_TAB_MEDIA',
  RESCAN_TAB: 'RESCAN_TAB',
  INSPECT_MANIFEST: 'INSPECT_MANIFEST',
  START_DOWNLOAD: 'START_DOWNLOAD',
  START_BATCH_DOWNLOAD: 'START_BATCH_DOWNLOAD',
  PAUSE_TASK: 'PAUSE_TASK',
  RESUME_TASK: 'RESUME_TASK',
  CANCEL_TASK: 'CANCEL_TASK',
  RETRY_TASK: 'RETRY_TASK',
  CLEAR_COMPLETED_TASKS: 'CLEAR_COMPLETED_TASKS',
  GET_TASKS: 'GET_TASKS',
  START_LIVE_RECORD: 'START_LIVE_RECORD',
  STOP_LIVE_RECORD: 'STOP_LIVE_RECORD',
  START_PAGE_RECORD: 'START_PAGE_RECORD',
  STOP_PAGE_RECORD: 'STOP_PAGE_RECORD',
  OPEN_DASHBOARD: 'OPEN_DASHBOARD',
  GET_SETTINGS: 'GET_SETTINGS',
  SAVE_SETTINGS: 'SAVE_SETTINGS',
  GET_HISTORY: 'GET_HISTORY',
  DELETE_HISTORY_ITEM: 'DELETE_HISTORY_ITEM',
  CLEAR_HISTORY: 'CLEAR_HISTORY',

  // Background -> Offscreen
  OFFSCREEN_START_DOWNLOAD: 'OFFSCREEN_START_DOWNLOAD',
  OFFSCREEN_PAUSE_TASK: 'OFFSCREEN_PAUSE_TASK',
  OFFSCREEN_RESUME_TASK: 'OFFSCREEN_RESUME_TASK',
  OFFSCREEN_CANCEL_TASK: 'OFFSCREEN_CANCEL_TASK',
  OFFSCREEN_START_LIVE_RECORD: 'OFFSCREEN_START_LIVE_RECORD',
  OFFSCREEN_STOP_LIVE_RECORD: 'OFFSCREEN_STOP_LIVE_RECORD',
  OFFSCREEN_INSPECT_URL: 'OFFSCREEN_INSPECT_URL',

  // Offscreen -> Background
  OFFSCREEN_TASK_UPDATE: 'OFFSCREEN_TASK_UPDATE',
  OFFSCREEN_TASK_COMPLETE: 'OFFSCREEN_TASK_COMPLETE',
  OFFSCREEN_TASK_ERROR: 'OFFSCREEN_TASK_ERROR',

  // Background -> Popup/Dashboard broadcasts
  TASKS_UPDATED: 'TASKS_UPDATED',
  MEDIA_UPDATED: 'MEDIA_UPDATED',
  HISTORY_UPDATED: 'HISTORY_UPDATED',
  RECORDING_UPDATED: 'RECORDING_UPDATED',

  // Background -> Content
  SCAN_DOM: 'SCAN_DOM',
  START_MEDIA_RECORDER: 'START_MEDIA_RECORDER',
  STOP_MEDIA_RECORDER: 'STOP_MEDIA_RECORDER',
  CAST_VIDEO: 'CAST_VIDEO'
};
