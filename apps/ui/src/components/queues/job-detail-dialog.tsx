import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '~/components/ui/dialog';
import { maskProtectedValues } from '~/lib/protected-values';
import { RetryJob } from './retry-job';
import { attemptSummary, jobTitle, prettyJobData, timingSummary, type JobRow } from '~/lib/queue-jobs';

interface JobDetailDialogProps {
  row: JobRow | null;
  projectId: string;
  onClose: () => void;
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-sm">{children}</dd>
    </div>
  );
}

export function JobDetailDialog({ row, projectId, onClose }: JobDetailDialogProps) {
  return (
    <Dialog open={row !== null} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-h-[85vh] max-w-2xl overflow-y-auto">
        {row && (
          <>
            <DialogHeader>
              <DialogTitle>{jobTitle(row)}</DialogTitle>
              <DialogDescription>
                {row.job.queue} · {row.outcome === 'failed' ? 'Failed' : 'Completed'} · {new Date(row.job.timestamp).toLocaleString()}
              </DialogDescription>
            </DialogHeader>
            <dl className="min-w-0 space-y-4">
              {row.outcome === 'failed' ? (
                <>
                  <Field label="Attempts">{attemptSummary(row.job)}</Field>
                  <Field label="Failure reason"><span className="break-words">{maskProtectedValues(row.job.failedReason || 'No reason recorded')}</span></Field>
                </>
              ) : (
                <Field label="Attempts">{row.job.attemptsMade}</Field>
              )}
              {timingSummary(row.job) && <Field label="Timing">{timingSummary(row.job)}</Field>}
              {row.outcome === 'failed' && (
                <Field label="Actions"><RetryJob projectId={projectId} queue={row.job.queue} jobId={row.job.jobId} failedAt={row.job.timestamp} /></Field>
              )}
              {row.outcome === 'failed' && row.job.stacktrace && (
                <Field label="Stack trace">
                  <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-all rounded bg-muted p-3 text-xs">{maskProtectedValues(row.job.stacktrace)}</pre>
                </Field>
              )}
              {row.outcome === 'failed' && row.job.jobData && (
                <Field label="Job data">
                  <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-all rounded bg-muted p-3 text-xs">{prettyJobData(row.job.jobData)}</pre>
                </Field>
              )}
            </dl>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
