const previousConflictMessage = 'Статус змінився в іншій вкладці.';

export function isStatusConflict(edit) {
  if (edit.issueStatus === undefined) {
    return edit.issue === 'conflict' || edit.issue === previousConflictMessage;
  }
  return edit.issueStatus === 409;
}
