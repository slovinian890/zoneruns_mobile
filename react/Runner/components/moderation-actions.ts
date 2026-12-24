/**
 * Report / block menus shared by the feed, profiles and chats. Built on
 * Alert so they look native on iOS without another dependency.
 */
import { Alert } from 'react-native';
import {
  REPORT_REASONS,
  ReportedContentType,
  blockUser,
  reportContent,
} from '@/services/moderationService';
import { showError, showSuccess } from '@/services/toast';

type ReportTarget = {
  contentType: ReportedContentType;
  reportedUserId: string;
  contentId?: string;
};

const CONTENT_LABEL: Record<ReportedContentType, string> = {
  user: 'this runner',
  post: 'this post',
  comment: 'this comment',
  message: 'this message',
  group_message: 'this message',
};

/** Asks for a reason, then files the report. */
export const showReportDialog = (target: ReportTarget): void => {
  Alert.alert(`Report ${CONTENT_LABEL[target.contentType]}`, 'Why are you reporting it? We review every report within 24 hours.', [
    ...REPORT_REASONS.map((reason) => ({
      text: reason,
      onPress: async () => {
        const result = await reportContent({ ...target, reason });
        if (result.success) showSuccess('Thanks for reporting', 'We will review it and remove anything that breaks our rules.');
        else showError('Your report wasn’t sent', result.error || 'Check your internet and try again.');
      },
    })),
    { text: 'Cancel', style: 'cancel' as const },
  ]);
};

/** Confirms, then blocks the user. `onBlocked` runs after a successful block. */
export const showBlockDialog = (userId: string, name: string, onBlocked?: () => void): void => {
  Alert.alert(
    `Block ${name}?`,
    'You will no longer see each other’s posts, comments or messages. They are not told that you blocked them.',
    [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Block',
        style: 'destructive',
        onPress: async () => {
          const result = await blockUser(userId);
          if (!result.success) {
            showError('They aren’t blocked yet', result.error || 'Check your internet and try again.');
            return;
          }
          onBlocked?.();
        },
      },
    ]
  );
};

/**
 * "…" menu for someone else's content: report it, or block its author.
 * For a whole user (profile, chat header) pass contentType 'user'.
 */
export const showModerationMenu = (target: ReportTarget, authorName: string, onBlocked?: () => void): void => {
  Alert.alert(authorName, undefined, [
    { text: `Report ${CONTENT_LABEL[target.contentType]}`, onPress: () => showReportDialog(target) },
    {
      text: `Block ${authorName}`,
      style: 'destructive',
      onPress: () => showBlockDialog(target.reportedUserId, authorName, onBlocked),
    },
    { text: 'Cancel', style: 'cancel' },
  ]);
};
