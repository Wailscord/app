import { useEffect, useRef, useState } from "react";
import { t } from "@/i18n";
import { getCurrentUserId, getMember } from "@/stores";
import { api } from "@/stores/actions/messages";
import { getRolePreview } from "@/stores/rolePreview";
import { groupQuestions, responseBody, sameAnswers, toggleAnswer, type Onboarding, type Question } from "./channelRoleAnswers";
import { listedConnections, type Connection } from "./onboarding";

const SAVE_DELAY = 1000;
const saves = new Map<string, Promise<unknown>>();

interface Customization extends Onboarding {
  connections?: Connection[];
  additional_connections?: Connection[];
}

function send(guildId: string, account: string, data: Customization, answers: ReadonlySet<string>) {
  const body = responseBody(data, answers, true);
  if (!body) return Promise.reject(new Error(t("4sILBU")));
  const run = async () => {
    if (getCurrentUserId() !== account || !getMember(guildId, account)) return;
    await api("PUT", `/guilds/${guildId}/onboarding-responses`, body);
  };
  const save = (saves.get(guildId) ?? Promise.resolve()).then(run, run);
  saves.set(guildId, save);
  const forget = () => { if (saves.get(guildId) === save) saves.delete(guildId); };
  save.then(forget, forget);
  return save.then(() => body);
}

function editable(guildId: string, account: string, data: Customization) {
  const member = getMember(guildId, account);
  return data.enabled && Array.isArray(data.responses) && !getRolePreview(guildId) && !!member && !member.pending;
}

export function useCommunityAnswers(guildId: string, account: string, open: boolean) {
  const [data, setData] = useState<Customization>();
  const [answers, setAnswers] = useState<ReadonlySet<string>>(new Set());
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [wanted, setWanted] = useState(open);
  const latest = useRef({ data, answers });
  latest.current = { data, answers };
  useEffect(() => { if (open) setWanted(true); }, [open]);
  useEffect(() => {
    if (!wanted) return;
    let active = true;
    setError("");
    const load = () => api<Customization>("GET", `/guilds/${guildId}/onboarding`);
    void (saves.get(guildId) ?? Promise.resolve()).then(load, load).then((result) => {
      if (!active) return;
      if (result?.guild_id !== guildId || !Array.isArray(result.prompts)) throw new Error(t("PD09Sl"));
      setData(result);
      setAnswers(new Set(Array.isArray(result.responses) ? result.responses : []));
    }).catch(() => { if (active) setError(t("4sILBU")); });
    return () => { active = false; };
  }, [wanted, attempt, guildId]);

  const canEdit = !!data && editable(guildId, account, data);
  const dirty = canEdit && !sameAnswers(data.responses ?? [], answers);
  function save(seen = false) {
    const { data, answers } = latest.current;
    if (!data || !editable(guildId, account, data)) return;
    if (sameAnswers(data.responses ?? [], answers) && !(seen && groupQuestions(data).count)) return;
    void send(guildId, account, data, answers).then((body) => {
      setError("");
      setData((current) => current && { ...current, ...(seen ? body : { responses: body.onboarding_responses }) });
    }, () => setError(t("4sILBU")));
  }
  useEffect(() => {
    if (!dirty || error) return;
    const timer = setTimeout(save, SAVE_DELAY);
    return () => clearTimeout(timer);
  }, [answers, dirty, error]);
  useEffect(() => open ? () => save(true) : undefined, [open, guildId]);

  return {
    data, answers, error, canEdit,
    connections: data ? listedConnections([...data.connections ?? [], ...data.additional_connections ?? []]) : [],
    retry: () => { if (data) { setError(""); save(); } else setAttempt(attempt + 1); },
    choose: (prompt: Question, id: string) => { setError(""); setAnswers((previous) => toggleAnswer(previous, prompt, id)); },
  };
}
