// Title bar search (#85.8 home design): "name#tag" + Enter opens a summoner, and
// typing suggests up to 5 summoners stored on team.gg.

import { useEffect, useState, type RefObject } from "react";
import type { RiotId, SummonerSuggestion } from "../../../shared/summoner";
import { SearchIcon } from "./icons";

/** "이름#태그" → Riot ID; a missing tag means KR1 like the web. */
export function parseSearch(text: string): RiotId | null {
  const value = text.trim();
  const separator = value.lastIndexOf("#");
  const gameName = (separator >= 0 ? value.slice(0, separator) : value).trim();
  const tagLine = (separator >= 0 ? value.slice(separator + 1) : "").trim() || "KR1";
  return gameName ? { gameName, tagLine } : null;
}

/** A summoner to open, with the icon and level when they came from a suggestion. */
export interface SummonerHint extends RiotId {
  profileIconUrl?: string;
  level?: number;
}

interface SearchBoxProps {
  inputRef: RefObject<HTMLInputElement | null>;
  onOpen: (hint: SummonerHint) => void;
}

export default function SearchBox({ inputRef, onOpen }: SearchBoxProps) {
  const [text, setText] = useState("");
  const [focused, setFocused] = useState(false);
  const [suggestions, setSuggestions] = useState<SummonerSuggestion[]>([]);
  const [active, setActive] = useState(-1);

  useEffect(() => {
    const keyword = text.trim();
    if (!keyword) {
      setSuggestions([]);
      return;
    }
    let current = true;
    const timer = window.setTimeout(() => {
      void window.teamgg.summoner.search(keyword).then((found) => {
        if (!current) return;
        setSuggestions(found);
        setActive(-1);
      });
    }, 200);
    return () => {
      current = false;
      window.clearTimeout(timer);
    };
  }, [text]);

  const open = (hint: SummonerHint) => {
    onOpen({ gameName: hint.gameName, tagLine: hint.tagLine, profileIconUrl: hint.profileIconUrl, level: hint.level });
    setText("");
    setSuggestions([]);
    inputRef.current?.blur();
  };

  const submit = () => {
    const picked = suggestions[active];
    if (picked) {
      open(picked);
      return;
    }
    const id = parseSearch(text);
    if (id) open(id);
  };

  const showSuggestions = focused && suggestions.length > 0;
  return (
    <label className={`search${showSuggestions ? " typing" : ""}`}>
      <SearchIcon />
      <input
        ref={inputRef}
        type="search"
        placeholder="소환사#태그, 챔피언 검색"
        spellCheck={false}
        value={text}
        onChange={(event) => {
          setText(event.currentTarget.value);
          // Typing means the box has focus even if the focus event has not arrived yet.
          setFocused(true);
        }}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            setText("");
            event.currentTarget.blur();
          } else if (event.key === "ArrowDown" && suggestions.length) {
            event.preventDefault();
            setActive((index) => (index + 1) % suggestions.length);
          } else if (event.key === "ArrowUp" && suggestions.length) {
            event.preventDefault();
            setActive((index) => (index <= 0 ? suggestions.length - 1 : index - 1));
          } else if (event.key === "Enter") {
            event.preventDefault();
            submit();
          }
        }}
      />
      <kbd>Ctrl K</kbd>
      {showSuggestions && (
        <div className="suggest" role="listbox">
          {suggestions.map((found, index) => (
            <div
              key={`${found.gameName}#${found.tagLine}`}
              role="option"
              aria-selected={index === active}
              className={`it${index === active ? " on" : ""}`}
              // Keep the input focused; open on mouse down before the blur hides the list.
              onMouseDown={(event) => {
                event.preventDefault();
                open(found);
              }}
              onMouseEnter={() => setActive(index)}
            >
              <img className="round" src={found.profileIconUrl} alt="" />
              <b>
                {found.gameName} <em>#{found.tagLine}</em>
              </b>
              <small>Lv. {found.level}</small>
            </div>
          ))}
          <div className="hint">Enter로 '{text.trim()}' 바로 검색 · ↑↓로 고르기</div>
        </div>
      )}
    </label>
  );
}
