import { uid } from "./time.js";

const stamp = (now) => now();
const cleanText = (value, max) => String(value || "").trim().slice(0, max);

export function addTodo(state, text, due = null, now = Date.now) {
  const value = cleanText(text, 120);
  if (!value) return state;
  return { ...state, todos: [...state.todos, { id: uid(), text: value, due: due || null, suggestion: null, source: "manual", done: false, updatedAt: stamp(now) }] };
}

export function updateTodo(state, id, fields, now = Date.now) {
  return { ...state, todos: state.todos.map((item) => {
    if (item.id !== id) return item;
    const text = cleanText(fields.text ?? item.text, 120);
    if (!text) return item;
    return { ...item, text, due: fields.due === undefined ? item.due : fields.due || null, updatedAt: stamp(now) };
  }) };
}

export function checkTodo(state, id, done, now = Date.now) {
  return { ...state, todos: state.todos.map((item) => item.id === id ? { ...item, done, updatedAt: stamp(now) } : item) };
}

export function deleteTodo(state, id) {
  return { ...state, todos: state.todos.filter((item) => item.id !== id) };
}

function changeBring(state, eventId, change) {
  return { ...state, events: state.events.map((event) => event.id === eventId ? change(event) : event) };
}

export function addBring(state, eventId, text, now = Date.now) {
  const value = cleanText(text, 120);
  if (!value) return state;
  return changeBring(state, eventId, (event) => {
    const bring = event.bring || [];
    if (bring.length >= 8 || bring.includes(value)) return event;
    return { ...event, bring: [...bring, value], bringUpdatedAt: { ...event.bringUpdatedAt, [value]: stamp(now) } };
  });
}

export function updateBring(state, eventId, oldText, text, now = Date.now) {
  const value = cleanText(text, 120);
  if (!value) return state;
  return changeBring(state, eventId, (event) => {
    const bring = event.bring || [];
    if (!bring.includes(oldText) || (value !== oldText && bring.includes(value))) return event;
    const dates = { ...event.bringUpdatedAt };
    delete dates[oldText];
    dates[value] = stamp(now);
    return { ...event, bring: bring.map((item) => item === oldText ? value : item),
      bringDone: (event.bringDone || []).map((item) => item === oldText ? value : item), bringUpdatedAt: dates };
  });
}

export function checkBring(state, eventId, text, done, now = Date.now) {
  return changeBring(state, eventId, (event) => {
    if (!(event.bring || []).includes(text)) return event;
    const checked = new Set(event.bringDone || []);
    if (done) checked.add(text);
    else checked.delete(text);
    return { ...event, bringDone: [...checked], bringUpdatedAt: { ...event.bringUpdatedAt, [text]: stamp(now) } };
  });
}

export function deleteBring(state, eventId, text) {
  return changeBring(state, eventId, (event) => {
    if (!(event.bring || []).includes(text)) return event;
    const dates = { ...event.bringUpdatedAt };
    delete dates[text];
    return { ...event, bring: event.bring.filter((item) => item !== text),
      bringDone: (event.bringDone || []).filter((item) => item !== text), bringUpdatedAt: dates };
  });
}
