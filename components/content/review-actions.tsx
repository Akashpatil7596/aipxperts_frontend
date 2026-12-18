"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { FormError, Modal } from "@/components/ui/modal";
import { useToast } from "@/components/ui/toast";
import { useAuth } from "@/context/auth-context";
import { api, getErrorMessage, getErrorStatus } from "@/lib/api";
import { contentKeys, refId, type ContentVersion, type UserRef } from "@/lib/content";
import { useTenantSettings } from "@/lib/queries";

const MAX_REASON = 2000;

interface ReviewTarget {
  contentId: string;
  title: string;
  version: { _id: string; versionNumber: number; authorId: UserRef; submittedBy?: UserRef };
  /** From the queue; computed from author/submitter otherwise. */
  isOwnSubmission?: boolean;
}

/** Is the signed-in user blocked from approving this version by the self-approval rule? */
export function useSelfApprovalBlock(target: ReviewTarget) {
  const { user } = useAuth();
  const { settings, isLoading } = useTenantSettings();
  const own =
    target.isOwnSubmission ??
    (refId(target.version.submittedBy) === user?.id || refId(target.version.authorId) === user?.id);
  // Until the rule is known, assume the default (self-approval not allowed).
  return { own, blocked: own && settings?.allowSelfApproval !== true, loading: own && isLoading };
}

/**
 * Approve / Reject for a version under review. Approve is hidden, with the
 * reason, when the self-approval rule forbids it; the API refuses it too.
 */
export function ReviewActions({
  target,
  layout = "inline",
  onDone,
}: {
  target: ReviewTarget;
  layout?: "inline" | "stacked";
  onDone?: (decision: "approved" | "rejected") => void;
}) {
  const { hasPermission } = useAuth();
  const { blocked, loading } = useSelfApprovalBlock(target);
  const [open, setOpen] = useState<"approve" | "reject" | null>(null);
  if (!hasPermission("review.approve")) return null;

  return (
    <div className={layout === "stacked" ? "space-y-3" : "flex flex-wrap items-center gap-2"}>
      <div className={layout === "stacked" ? "flex flex-col gap-2 sm:flex-row" : "flex gap-2"}>
        {!blocked && (
          <Button variant="success" onClick={() => setOpen("approve")} disabled={loading}>
            <Icon name="check" className="h-4 w-4" />
            Approve
          </Button>
        )}
        <Button variant="secondary" onClick={() => setOpen("reject")}>
          <Icon name="close" className="h-4 w-4" />
          Reject
        </Button>
      </div>
      {blocked && <SelfApprovalNotice compact={layout === "inline"} />}

      {open && (
        <DecisionModal
          kind={open}
          target={target}
          onClose={() => setOpen(null)}
          onDone={(d) => {
            setOpen(null);
            onDone?.(d);
          }}
        />
      )}
    </div>
  );
}

export function SelfApprovalNotice({ compact = false }: { compact?: boolean }) {
  const text =
    "You wrote or submitted this version, and this tenant doesn't allow self-approval. Another reviewer has to approve it. You can still reject it.";
  if (compact) {
    return (
      <span className="inline-flex items-center gap-1 text-xs text-slate-500" title={text}>
        <Icon name="lock" className="h-3.5 w-3.5" />
        Your submission: someone else must approve
      </span>
    );
  }
  return (
    <p className="flex gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm text-slate-600">
      <Icon name="lock" className="mt-0.5 h-4 w-4 shrink-0" />
      {text}
    </p>
  );
}

function DecisionModal({
  kind,
  target,
  onClose,
  onDone,
}: {
  kind: "approve" | "reject";
  target: ReviewTarget;
  onClose: () => void;
  onDone: (decision: "approved" | "rejected") => void;
}) {
  const id = useId();
  const toast = useToast();
  const queryClient = useQueryClient();
  const { activeTenant } = useAuth();
  const [text, setText] = useState("");
  const [touched, setTouched] = useState(false);
  const isReject = kind === "reject";
  const trimmed = text.trim();
  const reasonError = isReject && trimmed.length === 0 ? "A reason is required, so the author knows what to change." : null;

  const mutation = useMutation({
    mutationFn: async () => {
      const url = `/content/${target.contentId}/versions/${target.version._id}/${kind}`;
      const body = isReject ? { reason: trimmed } : trimmed ? { comment: trimmed } : {};
      return (await api.post<ContentVersion>(url, body)).data;
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: contentKeys.all(activeTenant?.id ?? null) });
      if (isReject) {
        toast.success(`Rejected v${target.version.versionNumber}`, `“${target.title}” goes back to its author.`);
      } else {
        toast.success(`Approved v${target.version.versionNumber}`, `“${target.title}” can now be published.`);
      }
      onDone(isReject ? "rejected" : "approved");
    },
    onError: async (error) => {
      // 409: decided by someone else or superseded meanwhile. Refresh what is shown.
      if (getErrorStatus(error) === 409) {
        await queryClient.invalidateQueries({ queryKey: contentKeys.all(activeTenant?.id ?? null) });
      }
    },
  });

  function submit() {
    setTouched(true);
    if (reasonError) return;
    mutation.mutate();
  }

  return (
    <Modal
      open
      onClose={onClose}
      busy={mutation.isPending}
      title={`${isReject ? "Reject" : "Approve"} v${target.version.versionNumber}?`}
      description={<>“{target.title}”</>}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={mutation.isPending}>
            Cancel
          </Button>
          <Button
            variant={isReject ? "danger" : "success"}
            onClick={submit}
            loading={mutation.isPending}
          >
            {isReject ? "Reject version" : "Approve version"}
          </Button>
        </>
      }
    >
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
        className="space-y-3"
      >
        {mutation.isError && <FormError message={getErrorMessage(mutation.error)} />}
        <p className="text-sm text-slate-600">
          {isReject
            ? "The version is closed for review. The author edits the content, which creates a new version, and submits that."
            : "Approved versions can be published or scheduled by a publisher."}
        </p>
        <div>
          <label htmlFor={id} className="block text-sm font-medium text-slate-700">
            {isReject ? "Reason (required)" : "Comment (optional)"}
          </label>
          <textarea
            id={id}
            autoFocus
            rows={5}
            maxLength={MAX_REASON}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onBlur={() => setTouched(true)}
            aria-invalid={touched && reasonError ? true : undefined}
            aria-describedby={`${id}-help`}
            placeholder={isReject ? "What needs to change before this can be approved?" : "Anything the author should know"}
            className={`mt-1.5 block w-full rounded-lg border px-3 py-2 text-sm focus:ring-2 focus:outline-none ${
              touched && reasonError
                ? "border-red-400 focus:border-red-500 focus:ring-red-100"
                : "border-slate-300 focus:border-indigo-500 focus:ring-indigo-100"
            }`}
          />
          <div id={`${id}-help`} className="mt-1 flex justify-between gap-3 text-xs">
            <span className="text-red-600">{touched && reasonError}</span>
            <span className="text-slate-400 tabular-nums">
              {text.length} / {MAX_REASON}
            </span>
          </div>
        </div>
      </form>
    </Modal>
  );
}

/** "Submit vN for review" — only the current draft version can be submitted. */
export function SubmitForReviewButton({
  contentId,
  version,
  disabledReason,
  onSubmitted,
}: {
  contentId: string;
  version: { _id: string; versionNumber: number };
  /** Shown as the reason when set, e.g. unsaved edits. */
  disabledReason?: string | null;
  onSubmitted?: () => void;
}) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const { activeTenant } = useAuth();

  const submit = useMutation({
    mutationFn: async () =>
      (await api.post<ContentVersion>(`/content/${contentId}/versions/${version._id}/submit`)).data,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: contentKeys.all(activeTenant?.id ?? null) });
      toast.success(`v${version.versionNumber} submitted for review`, "Reviewers will see it in their queue.");
      onSubmitted?.();
    },
    onError: async (error) => {
      toast.error("Couldn't submit for review", getErrorMessage(error));
      await queryClient.invalidateQueries({ queryKey: contentKeys.all(activeTenant?.id ?? null) });
    },
  });

  return (
    <Button
      onClick={() => submit.mutate()}
      loading={submit.isPending}
      disabled={Boolean(disabledReason)}
      title={disabledReason ?? undefined}
    >
      <Icon name="approvals" className="h-4 w-4" />
      Submit v{version.versionNumber} for review
    </Button>
  );
}
