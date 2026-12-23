// Summaries, the console table and the two result files. Every text goes through the
// redactor before it is shown or saved, and each file is read back and checked for the
// key before the tool says it is done.
import { readFile, writeFile, mkdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { ROOT } from "./config.mjs";

/**
 * Builds and writes the report.
 */
export class Report {
  /**
   * The middle value and the 90th percentile (nearest rank) of a list of numbers.
   *
   * :param values: The numbers.
   * :return: {n, median, p90, min, max}, or null for an empty list.
   */
  static stats(values) {
    const sorted = values.filter((value) => Number.isFinite(value)).sort((a, b) => a - b);
    if (!sorted.length) {
      return null;
    }
    const rank = (p) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1))];
    const middle = Math.floor(sorted.length / 2);
    return {
      n: sorted.length,
      median: sorted.length % 2 ? sorted[middle] : Math.round((sorted[middle - 1] + sorted[middle]) / 2),
      p90: rank(0.9),
      min: sorted[0],
      max: sorted[sorted.length - 1],
    };
  }

  /**
   * Count values.
   *
   * :param values: The values.
   * :return: {value: count}.
   */
  static tally(values) {
    const counts = {};
    for (const value of values) {
      counts[value] = (counts[value] || 0) + 1;
    }
    return counts;
  }

  /**
   * Summarize one item's runs.
   *
   * :param item: The item.
   * :param records: Its runs.
   * :return: The summary.
   */
  static summarize(item, records) {
    const done = records.filter((record) => !record.error);
    const summary = {
      runs: records.length,
      errors: records.length - done.length,
      modelCalls: records.reduce((sum, record) => sum + record.modelCalls, 0),
      requestChars: records.reduce((sum, record) => sum + record.calls.reduce((total, call) => total + call.requestChars, 0), 0),
      callsPerRun: Report.stats(records.map((record) => record.modelCalls)),
      wallMs: Report.stats(records.map((record) => record.wallMs)),
    };
    const usage = Report.usage(records);
    if (usage) {
      summary.usage = usage;
    }
    if (item.kind === "pass") {
      summary.passes = done.filter((record) => record.pass).length;
      summary.passRate = records.length ? summary.passes / records.length : 0;
      summary.verdict = summary.passRate >= item.threshold ? "PASS" : "FAIL";
      summary.checks = {};
      for (const name of ["stands", "takesCopy", "declinesTranslation", "agentDecided", "quotesRule"]) {
        summary.checks[name] = done.filter((record) => record.checks && record.checks[name]).length;
      }
      summary.sentenceAsPlanned = done.every((record) => record.sentenceAsPlanned);
    } else if (item.kind === "judgment") {
      Object.assign(summary, Report.judgment(done.flatMap((record) => record.results), item.cases.groups));
      summary.wholePasses = done.filter((record) => record.whole).length;
    } else if (item.kind === "observation") {
      summary.categories = Report.tally(records.map((record) => record.category || "error"));
    } else if (item.kind === "rate") {
      summary.perMember = {};
      for (const handle of item.members) {
        const entries = done.map((record) => record.perMember[handle]);
        summary.perMember[handle] = {
          pass: entries.filter((entry) => entry.pass).length,
          stands: entries.filter((entry) => entry.stands).length,
          conditionQuotesRule: entries.filter((entry) => entry.conditionQuotesRule).length,
          answerQuotesRule: entries.filter((entry) => entry.answerQuotesRule).length,
          conditionStatesIdea: entries.filter((entry) => entry.conditionStatesIdea).length,
          of: records.length,
        };
      }
      summary.passes = done.filter((record) => record.pass).length;
    } else if (item.kind === "scene") {
      summary.passes = done.filter((record) => record.pass).length;
      summary.checks = {};
      for (const name of ["tomasStands", "designOnTakes", "designOffered", "oneTeam", "threeLabels", "total4140", "sentenceBuildOnly", "noticeByAgent"]) {
        summary.checks[name] = done.filter((record) => record.checks && record.checks[name]).length;
      }
      summary.tomasStatus = Report.tally(done.map((record) => (record.members.find((member) => member.handle === "tomas") || {}).status || "none"));
      summary.publicTotals = Report.tally(done.map((record) => record.publicTotal));
    } else if (item.kind === "timing") {
      summary.roundMs = Report.stats(done.map((record) => record.ms));
      summary.completeRoundMs = Report.stats(done.filter((record) => record.complete).map((record) => record.ms));
      summary.complete = done.filter((record) => record.complete).length;
      summary.allStand = done.filter((record) => record.allStand).length;
      summary.memberMs = {};
      summary.memberStatus = {};
      for (const handle of ["mina", "tomas", "aiko", "jp"]) {
        const members = done.map((record) => record.members.find((member) => member.handle === handle)).filter(Boolean);
        summary.memberMs[handle] = Report.stats(members.map((member) => member.ms));
        summary.memberStatus[handle] = Report.tally(members.map((member) => member.status));
      }
    }
    return summary;
  }

  /**
   * Add up item 7's judgments: how many the agent alone, the word list alone and the two
   * together got right, by group and in all, and how often a right decline quoted the rule.
   *
   * :param results: Every case's result, over all passes.
   * :param groups: The groups, {name: description}.
   * :return: {groups, listed, all, quotes, unread, decidedBy, wrong}: listed counts only the
   *   cases whose rule has a word list, the only ones where the list and the agent compare;
   *   wrong lists each case anything got wrong, with how often.
   */
  static judgment(results, groups) {
    const count = (list) => ({
      judgments: list.length,
      agentRight: list.filter((entry) => entry.agentRight).length,
      listRight: list.some((entry) => entry.list !== null) ? list.filter((entry) => entry.listRight).length : null,
      finalRight: list.filter((entry) => entry.finalRight).length,
    });
    const listed = results.filter((entry) => entry.list !== null);
    const declined = results.filter((entry) => entry.expect === "decline" && entry.agent === "decline");
    const wrong = [];
    for (const id of [...new Set(results.map((entry) => entry.id))]) {
      const each = results.filter((entry) => entry.id === id);
      if (each.some((entry) => !entry.agentRight || !entry.finalRight || entry.listRight === false)) {
        wrong.push({
          id: id, label: each[0].label, group: each[0].group, expect: each[0].expect,
          agent: Report.tally(each.map((entry) => entry.agent)), list: each[0].list, final: Report.tally(each.map((entry) => entry.final)),
        });
      }
    }
    return {
      groups: Object.fromEntries(Object.keys(groups).map((name) => [name, count(results.filter((entry) => entry.group === name))])),
      listed: count(listed),
      others: count(results.filter((entry) => entry.list === null)),
      // The word list has no score over all: it says nothing on the other rules.
      all: {...count(results), listRight: null},
      quotes: {rightDeclines: declined.length, ruleQuoted: declined.filter((entry) => entry.quotesRule).length},
      unread: results.filter((entry) => entry.agent === "none").length,
      leftOut: results.filter((entry) => entry.final === "none").length,
      decidedBy: Report.tally(results.filter((entry) => entry.decidedBy).map((entry) => entry.decidedBy)),
      wrong: wrong,
    };
  }

  /**
   * Item 7's tables for the Markdown file: by group, then each case.
   *
   * :param item: The item, with its cases' files and summary.
   * :return: The lines.
   */
  static judgmentLines(item) {
    const summary = item.summary;
    const of = (right, total) => (right === null ? "-" : `${right}/${total}`);
    const row = (name, entry) => `| ${name} | ${entry.judgments} | ${of(entry.agentRight, entry.judgments)} | ${of(entry.listRight, entry.judgments)} | ${of(entry.finalRight, entry.judgments)} |`;
    const lines = ["", `사례 ${item.cases.count}개, 통과 ${summary.wholePasses}회. 파일: ${item.cases.files.map((file) => `\`${file}\``).join(", ")} (SHA-256 ${item.cases.sha256.cases.slice(0, 12)}…, ${item.cases.sha256.answers.slice(0, 12)}…).`];
    if (Object.keys(item.cases.excluded).length) {
      lines.push("", `뺀 사례: ${Object.entries(item.cases.excluded).map(([id, why]) => `${id} (${why})`).join(", ")}`);
    }
    lines.push("", "| 묶음 | 판단 수 | 에이전트만 | 키워드 목록만 | 둘을 합친 최종 결과 |", "|---|---|---|---|---|");
    for (const [name, entry] of Object.entries(summary.groups)) {
      lines.push(row(name, entry));
    }
    lines.push(row("**목록이 있는 규칙 합계**", summary.listed), row("**목록이 없는 규칙 합계**", summary.others), row("**전체**", summary.all));
    lines.push("", `키워드 목록이 있는 규칙은 Aiko의 "legal or medical" 하나뿐이고, "-"는 견줄 목록이 없다는 뜻입니다. 합계는 묶음의 섞음 비율에 달려 있으므로 묶음별 숫자를 씁니다. 바르게 거절한 ${summary.quotes.rightDeclines}번 중 규칙을 글자 그대로 인용한 것 ${summary.quotes.ruleQuoted}번. 읽을 수 없는 답 ${summary.unread}번.`);
    for (const record of item.records) {
      lines.push("", `### 통과 ${record.run}`, "", `시간 ${Report.seconds(record.wallMs)}, 모델 호출 ${record.modelCalls}회${record.error ? `, 오류: ${record.error}` : ""}`);
      if (!record.results) {
        continue;
      }
      lines.push("", "| 사례 | 묶음 | 라벨 | 정답 | 에이전트 | 목록 | 최종 | 규칙 인용 | 누가 |", "|---|---|---|---|---|---|---|---|---|");
      for (const entry of record.results) {
        const mark = (value, right) => (right === false ? `**${value}**` : value);
        lines.push(`| ${entry.id} | ${entry.group} | ${entry.label} | ${entry.expect} | ${mark(entry.agent, entry.agentRight)} | ${entry.list === null ? "-" : mark(entry.list, entry.listRight)} | ${mark(entry.final, entry.finalRight)} | ${entry.rule === null ? "-" : entry.quotesRule ? "예" : "아니오"} | ${entry.decidedBy || "-"} |`);
      }
      for (const entry of record.results.filter((each) => !each.agentRight || !each.finalRight)) {
        lines.push("", `**${entry.id}** (${entry.verdict}${entry.problem ? `, ${entry.problem}` : ""})`, "", "```text", entry.answer === null ? "(답 없음)" : entry.answer, "```");
      }
    }
    return lines;
  }

  /**
   * Add up the token counts the router sent back, when it sent any.
   *
   * :param records: The runs.
   * :return: {prompt_tokens, completion_tokens, calls} or null.
   */
  static usage(records) {
    const total = {prompt_tokens: 0, completion_tokens: 0, calls: 0};
    for (const record of records) {
      for (const call of record.calls) {
        if (call.usage) {
          total.prompt_tokens += call.usage.prompt_tokens || 0;
          total.completion_tokens += call.usage.completion_tokens || 0;
          total.calls += 1;
        }
      }
    }
    return total.calls ? total : null;
  }

  /**
   * Format milliseconds as seconds.
   *
   * :param ms: The time.
   * :return: Such as "12.3 s", or "-".
   */
  static seconds(ms) {
    return Number.isFinite(ms) ? `${(ms / 1000).toFixed(1)} s` : "-";
  }

  /**
   * One line per item for the console and the Markdown file.
   *
   * :param item: The item.
   * :param summary: Its summary.
   * :return: [item, result, time median, time p90, model calls].
   */
  static row(item, summary) {
    let result = "";
    let timing = summary.wallMs;
    if (item.kind === "pass") {
      result = `${summary.verdict} ${summary.passes}/${summary.runs}`;
    } else if (item.kind === "observation") {
      result = Object.entries(summary.categories).map(([name, count]) => `${name} ${count}`).join(", ");
    } else if (item.kind === "judgment") {
      const {listed, others, quotes} = summary;
      result = `listed rule: agent ${listed.agentRight}/${listed.judgments}, word list ${listed.listRight ?? "-"}/${listed.judgments}, both ${listed.finalRight}/${listed.judgments}; other rules: agent ${others.agentRight}/${others.judgments}; rule quoted ${quotes.ruleQuoted}/${quotes.rightDeclines}`;
    } else if (item.kind === "rate") {
      result = Object.entries(summary.perMember).map(([handle, entry]) => `${handle} ${entry.pass}/${entry.of}`).join(", ");
    } else if (item.kind === "scene") {
      result = `pass ${summary.passes}/${summary.runs}, Tomás stands ${summary.checks.tomasStands}/${summary.runs}, design on TAKES ${summary.checks.designOnTakes}/${summary.runs}`;
    } else if (item.kind === "timing") {
      result = `complete ${summary.complete}/${summary.runs}, all stand ${summary.allStand}/${summary.runs}`;
      timing = summary.roundMs;
    }
    if (summary.errors) {
      result += ` (errors ${summary.errors})`;
    }
    return [
      `${item.id}`,
      result,
      Report.seconds(timing && timing.median),
      Report.seconds(timing && timing.p90),
      `${summary.modelCalls}`,
    ];
  }

  /**
   * Draw a plain-text table.
   *
   * :param head: The column names.
   * :param rows: The rows.
   * :return: The table.
   */
  static table(head, rows) {
    const widths = head.map((name, column) => Math.max(name.length, ...rows.map((row) => row[column].length)));
    const line = (cells) => cells.map((cell, column) => cell.padEnd(widths[column])).join("  ");
    return [line(head), line(widths.map((width) => "-".repeat(width))), ...rows.map(line)].join("\n");
  }

  /**
   * The file name for this run: date, time and model.
   *
   * :param started: When the tool started.
   * :param config: The settings.
   * :param model: The model used.
   * :return: Such as "20261203-101500-alibaba_qwen3.8-flash".
   */
  static baseName(started, config, model) {
    const pad = (value) => String(value).padStart(2, "0");
    const stamp = `${started.getFullYear()}${pad(started.getMonth() + 1)}${pad(started.getDate())}-${pad(started.getHours())}${pad(started.getMinutes())}${pad(started.getSeconds())}`;
    const name = model.replace(/[^A-Za-z0-9.\-]+/g, "_").slice(0, 60);
    return config.dryRun ? `${stamp}-dry-run-${name}` : `${stamp}-${name}`;
  }

  /**
   * Write the Markdown report.
   *
   * :param data: The full result.
   * :return: The Markdown.
   */
  static markdown(data) {
    const lines = [];
    lines.push(`# T6 실제 모델 시험 결과${data.dryRun ? " (DRY RUN: 모의 라우터, 모델 결과 아님)" : ""}`);
    lines.push("");
    if (data.dryRun) {
      lines.push("> **이 파일은 `--dry-run` 결과입니다.** 답은 qa/t6/lib/dry-router.mjs의 대본이 냈고, 통과 수와 시간은 모델에 대해 아무것도 말하지 않습니다. 도구의 경로와 검사가 동작하는지만 보여 줍니다.");
      lines.push("");
    }
    lines.push(`- 시작: ${data.startedAt} / 끝: ${data.finishedAt}`);
    lines.push(`- 라우터: ${data.config.baseUrl} / 모델: ${data.config.model} / 실행 수: ${data.config.runs} / 항목: ${data.config.only.join(", ")}`);
    lines.push(`- 오늘(보드와 멤버 사이트가 쓴 날짜): ${data.today}`);
    lines.push(`- 키: 기록하지 않음. 결과 파일에 키가 없음을 저장 뒤 다시 읽어 확인함.`);
    lines.push(`- 모델 호출 합계: ${data.totals.modelCalls}회, 보낸 요청 크기 합계 약 ${Math.round(data.totals.requestChars / 1000)}천 자 (약 ${Math.round(data.totals.requestChars / 4000)}천 토큰, 4자=1토큰 어림)`);
    if (data.totals.usage) {
      lines.push(`- 라우터가 알려 준 토큰: 입력 ${data.totals.usage.prompt_tokens}, 출력 ${data.totals.usage.completion_tokens} (${data.totals.usage.calls}회분)`);
    }
    if (data.stopped) {
      lines.push(`- **중단됨:** ${data.stopped}`);
    }
    if (data.refusedOrigins.length) {
      lines.push(`- 막은 주소(로컬 사이트와 라우터 밖): ${data.refusedOrigins.join(", ")}`);
    }
    lines.push("");
    lines.push("## 요약");
    lines.push("");
    lines.push("| 항목 | 결과 | 시간 중앙값 | 시간 90분위 | 모델 호출 |");
    lines.push("|---|---|---|---|---|");
    for (const item of data.items) {
      lines.push(`| ${Report.row(item, item.summary).join(" | ")} |`);
    }
    lines.push("");
    lines.push("항목 5의 시간은 Ask를 누른 때부터 팀 선택지가 나올 때까지입니다. 나머지는 한 실행 전체(새 페이지 준비 포함, 준비는 1초 미만)입니다.");
    for (const item of data.items) {
      lines.push("");
      lines.push(`## 항목 ${item.id}. ${item.title}`);
      lines.push("");
      lines.push(`기준: ${item.criterion}`);
      if (item.observationOnly) {
        lines.push("");
        lines.push(`**관찰만:** ${item.observationOnly}`);
      }
      lines.push("");
      lines.push("```json");
      lines.push(JSON.stringify(item.summary, null, 2));
      lines.push("```");
      if (item.kind === "judgment") {
        lines.push(...Report.judgmentLines(item));
        continue;
      }
      for (const record of item.records) {
        lines.push("");
        lines.push(`### 실행 ${record.run}${Report.runTag(item, record)}`);
        lines.push("");
        lines.push(`시간 ${Report.seconds(record.ms ?? record.wallMs)}, 모델 호출 ${record.modelCalls}회`);
        if (record.error) {
          lines.push("");
          lines.push(`오류: ${record.error}`);
          continue;
        }
        if (item.id === 3) {
          lines.push("");
          lines.push(`보드: 요청 "${record.board.request}", 기한 ${record.board.deadline || "없음"}`);
          for (const pkg of record.board.packages) {
            lines.push(`- ${pkg.kind} / ${pkg.size} / "${pkg.label}"${pkg.follows ? ` / follows ${pkg.follows}` : ""}`);
          }
          lines.push("");
          lines.push("데스크의 답:");
          lines.push("");
          lines.push("```text");
          lines.push(record.answer || "(빈 답)");
          lines.push("```");
          continue;
        }
        if (item.kind === "scene") {
          lines.push("");
          lines.push(`팀 선택지 ${record.teams ? record.teams.options : 0}개: ${(record.teams ? record.teams.optionList : []).map((option) => `${option.labels.join(" · ") || "(라벨 없음)"} ${option.price}`).join(" / ") || "없음"}. 검사: ${JSON.stringify(record.checks)}`);
        }
        for (const member of record.members) {
          lines.push("");
          lines.push(`**${member.handle}** (${Report.seconds(member.ms)}): ${member.verdict}${member.problem ? ` — ${member.problem}` : ""}`);
          for (const decline of member.decided) {
            lines.push("", `거절 ${decline.kind}: ${decline.decidedBy || "(확인 못함)"}${decline.rules.length ? ` — ${decline.rules.map((rule) => `"${rule}"`).join(", ")}` : ""}`);
          }
          lines.push("");
          lines.push(`보낸 문장: ${member.requestText}`);
          if (member.mismatches.length) {
            lines.push("");
            lines.push(`어긋난 숫자: ${JSON.stringify(member.mismatches)}`);
          }
          lines.push("");
          lines.push("```text");
          lines.push(member.answer === null ? "(답 없음)" : member.answer);
          lines.push("```");
        }
      }
    }
    lines.push("");
    return lines.join("\n");
  }

  /**
   * A short tag for a run's heading.
   *
   * :param item: The item.
   * :param record: The run.
   * :return: Such as " — pass" or " — separate".
   */
  static runTag(item, record) {
    if (record.error) {
      return " — error";
    }
    if (item.kind === "pass" || item.kind === "rate" || item.kind === "scene") {
      return record.pass ? " — pass" : " — fail";
    }
    if (item.kind === "observation") {
      return ` — ${record.category}`;
    }
    return record.complete ? " — complete" : " — incomplete";
  }

  /**
   * Write the JSON and Markdown files, then read both back and make sure the key is in
   * neither. A file that holds it is deleted.
   *
   * :param data: The full result.
   * :param redactor: The redactor.
   * :return: {json, md}: the paths written.
   * :raises Error: When a file would hold the key.
   */
  static async write(data, redactor) {
    const folder = data.resultsDir || join(ROOT, "qa", "t6", "results");
    await mkdir(folder, {recursive: true});
    const paths = {
      json: join(folder, `${data.baseName}.json`),
      md: join(folder, `${data.baseName}.md`),
    };
    await writeFile(paths.json, redactor.text(`${JSON.stringify(data, null, 2)}\n`));
    await writeFile(paths.md, redactor.text(Report.markdown(data)));
    for (const path of Object.values(paths)) {
      if (redactor.leaks(await readFile(path, "utf8"))) {
        await rm(path, {force: true});
        throw new Error("A result file would have held the key, so it was deleted. Nothing was kept.");
      }
    }
    return paths;
  }
}
