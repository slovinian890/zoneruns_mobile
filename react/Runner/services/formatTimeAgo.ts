/** "just now", "35s ago", "12min ago", "6h ago", "3d ago" — empty for a missing or invalid timestamp. */
export function formatTimeAgo(timestamp: string): string {
  if (!timestamp) return '';
  const time = new Date(timestamp).getTime();
  if (isNaN(time)) return '';
  const seconds = Math.floor((Date.now() - time) / 1000);
  if (seconds < 0) return 'just now';
  if (seconds < 60) return `${seconds}s ago`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}
