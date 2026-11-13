import { useState } from "react";
import { addTodo, updateTodo, checkTodo, deleteTodo, addBring, updateBring, checkBring, deleteBring } from "../lib/taskItems.js";

export default function TasksTab({ data, commit, storageOk }) {
  const [text, setText] = useState("");
  const [due, setDue] = useState("");
  const add = (event) => {
    event.preventDefault();
    if (!text.trim()) return;
    commit((state) => addTodo(state, text, due));
    setText("");
    setDue("");
  };
  const events = data.events.filter((event) => !event.example);
  return (
    <section>
      {!storageOk && <p className="banner warn">이 브라우저에 저장할 수 없는 상태예요. 새로고침하면 변경 내용이 사라질 수 있어요.</p>}
      <h2>할 일</h2>
      <div className="panel">
        <form className="task-form" onSubmit={add}>
          <label>할 일<input value={text} onChange={(event) => setText(event.target.value)} maxLength={120} placeholder="할 일 추가" /></label>
          <label>기한 (선택)<input type="date" value={due} onChange={(event) => setDue(event.target.value)} /></label>
          <button className="primary" type="submit">추가</button>
        </form>
        {!data.todos.length && <p className="empty">할 일이 없어요.</p>}
        <ul className="task-list">
          {data.todos.map((todo) => <TodoItem key={todo.id} todo={todo} commit={commit} />)}
        </ul>
      </div>
      <h2>준비물</h2>
      {!events.length && <p className="empty">일정을 추가하면 준비물을 적을 수 있어요.</p>}
      <div className="task-events">
        {events.map((event) => <BringEvent key={event.id} event={event} commit={commit} />)}
      </div>
    </section>
  );
}

function TodoItem({ todo, commit }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(todo.text);
  const [due, setDue] = useState(todo.due || "");
  const save = (event) => {
    event.preventDefault();
    if (!text.trim()) return;
    commit((state) => updateTodo(state, todo.id, { text, due }));
    setEditing(false);
  };
  return <li className="task-item">
    {editing ? <form className="task-edit" onSubmit={save}>
      <label>할 일<input value={text} onChange={(event) => setText(event.target.value)} maxLength={120} /></label>
      <label>기한<input type="date" value={due} onChange={(event) => setDue(event.target.value)} /></label>
      <div className="actions"><button className="small primary" type="submit">저장</button><button className="small" type="button" onClick={() => setEditing(false)}>취소</button></div>
    </form> : <>
      <label className="task-check"><input type="checkbox" checked={!!todo.done} onChange={(event) => commit((state) => checkTodo(state, todo.id, event.target.checked))} aria-label={`${todo.text} 완료`} />
        <span className={todo.done ? "task-done" : ""}>{todo.text}{todo.due && <small>기한 {todo.due}</small>}{todo.suggestion && <small>{todo.suggestion}</small>}</span>
      </label>
      <div className="actions"><button className="small" onClick={() => { setText(todo.text); setDue(todo.due || ""); setEditing(true); }}>수정</button><button className="small danger" onClick={() => commit((state) => deleteTodo(state, todo.id))}>삭제</button></div>
    </>}
  </li>;
}

function BringEvent({ event, commit }) {
  const [text, setText] = useState("");
  const add = (submit) => {
    submit.preventDefault();
    if (!text.trim()) return;
    commit((state) => addBring(state, event.id, text));
    setText("");
  };
  return <div className="panel">
    <div><h3>{event.title}</h3><p className="note">{event.date || (event.recur ? `매주 · ${event.recur.from} ~ ${event.recur.until}` : "날짜 없음")}</p></div>
    <ul className="task-list">{(event.bring || []).map((item) => <BringItem key={item} item={item} event={event} commit={commit} />)}</ul>
    {!(event.bring || []).length && <p className="empty">준비물이 없어요.</p>}
    <form className="task-add" onSubmit={add}>
      <label>준비물<input value={text} onChange={(change) => setText(change.target.value)} maxLength={120} placeholder="준비물 추가" /></label>
      <button className="small primary" type="submit" disabled={(event.bring || []).length >= 8 || (event.bring || []).includes(text.trim())}>추가</button>
    </form>
    {(event.bring || []).length >= 8 && <p className="note">준비물은 일정당 최대 8개예요.</p>}
  </div>;
}

function BringItem({ item, event, commit }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(item);
  const checked = (event.bringDone || []).includes(item);
  const save = (submit) => {
    submit.preventDefault();
    if (!text.trim() || (text.trim() !== item && (event.bring || []).includes(text.trim()))) return;
    commit((state) => updateBring(state, event.id, item, text));
    setEditing(false);
  };
  return <li className="task-item">
    {editing ? <form className="task-edit" onSubmit={save}>
      <label>준비물<input value={text} onChange={(change) => setText(change.target.value)} maxLength={120} /></label>
      <div className="actions"><button className="small primary" type="submit">저장</button><button className="small" type="button" onClick={() => setEditing(false)}>취소</button></div>
    </form> : <>
      <label className="task-check"><input type="checkbox" checked={checked} onChange={(change) => commit((state) => checkBring(state, event.id, item, change.target.checked))} aria-label={`${item} 챙김`} /><span className={checked ? "task-done" : ""}>{item}</span></label>
      <div className="actions"><button className="small" onClick={() => { setText(item); setEditing(true); }}>수정</button><button className="small danger" onClick={() => commit((state) => deleteBring(state, event.id, item))}>삭제</button></div>
    </>}
  </li>;
}
