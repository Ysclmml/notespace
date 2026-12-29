// All renderers pass only unformatted text. Never infer project state from
// a sentence, a hyperlink label, a formula or a source-code sample.
function isStatusColumn(header: string) {
  return /^(?:(?:当前|任务|需求|处理|执行|验证|审核|发布|验收|工单|项目|审批|测试|跟进)?状态|进度|进展|status|progress|task status)$/iu.test(
    header.trim(),
  );
}

function statusTone(value: string) {
  const label = value.trim();
  if (
    /^(?:已完成|已关闭|已上线|已通过|已发布|已解决|已确认|通过|done|completed|passed|resolved|closed)$/iu.test(
      label,
    )
  )
    return "done";
  if (
    /^(?:进行中|处理中|执行中|联调中|审批中|验证中|审核中|开发中|测试中|in progress|in review)$/iu.test(
      label,
    )
  )
    return "active";
  if (
    /^(?:未开始|待开始|待办|待处理|待确认|待审核|待验证|待验收|待定|待审批|待测试|not started|pending|todo|to do)$/iu.test(
      label,
    )
  )
    return "pending";
  if (
    /^(?:未通过|已阻塞|阻塞|已逾期|已延期|延期|失败|blocked|failed|overdue)$/iu.test(label)
  )
    return "blocked";
  return undefined;
}

export function isProgressColumn(header: string) {
  return /^(?:进度|完成进度|处理进度|项目进度|任务进度|完成度|完成率|progress|completion|% complete)$/iu.test(
    header.trim(),
  );
}

export function progressValue(value: string) {
  const match = /^(\d{1,3}(?:\.\d+)?)\s*[%％]$/u.exec(value.trim());
  if (!match || Number(match[1]) > 100) return undefined;
  return Number(match[1]) + "%";
}

function priorityTone(value: string) {
  if (/^(?:P0|紧急|最高|严重|critical|urgent)$/iu.test(value)) return "blocked";
  if (/^(?:P1|高|高风险|high)$/iu.test(value)) return "pending";
  if (/^(?:P2|中|中风险|medium|normal)$/iu.test(value)) return "active";
  if (/^(?:P3|低|低风险|low)$/iu.test(value)) return "muted";
}

function resultTone(value: string) {
  if (/^(?:合格|正常|成功|允许|放行|OK|pass|success)$/iu.test(value)) return "done";
  if (/^(?:不合格|异常|拒绝|拦截|NG|fail|rejected)$/iu.test(value)) return "blocked";
  if (/^(?:待复核|待复测|待检|复检|待判定|pending)$/iu.test(value)) return "pending";
  return statusTone(value);
}

// Pick the classifier once per column, not for every row on each edit.
export function columnTone(header: string) {
  const title = header.trim();
  if (isStatusColumn(title)) return statusTone;
  if (/^(?:优先级|风险|风险等级|严重程度|priority|severity|risk(?: level)?)$/iu.test(title))
    return priorityTone;
  if (
    /^(?:(?:检验|测试|复核|验收|验证|审核|检测|判定|执行)?结果|判定|结论|result|test result|outcome)$/iu.test(
      title,
    )
  )
    return resultTone;
}

// Only the opening line of an ordinary quote is a callout marker.
export function calloutType(firstText: string) {
  return /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\][ \t]*(?:\r?\n|$)/iu
    .exec(firstText)?.[1]
    ?.toLowerCase();
}
