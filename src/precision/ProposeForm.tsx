import { useId, useState, type FormEvent } from 'react';
import { matchRecipe, recipes, type RecipeId } from './recipes';

/** A typed request for proposals. The recipe is suggested from the words and is
 * always the user's to change. Another input, such as speech, can fill the same text. */
export function ProposeForm({ onPropose }: { onPropose: (recipe: RecipeId, request: string) => void }) {
  const id = useId();
  const [request, setRequest] = useState('');
  const [chosen, setChosen] = useState<RecipeId | null>(null);
  const [problem, setProblem] = useState('');
  const recipe = chosen ?? matchRecipe(request);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!recipe) {
      setProblem('Choose a recipe. Nothing in the description names one yet.');
      return;
    }
    try {
      onPropose(recipe, request);
      setRequest('');
      setChosen(null);
      setProblem('');
    } catch (cause) {
      setProblem(cause instanceof Error ? cause.message : String(cause));
    }
  };

  return <form className="propose-form" onSubmit={submit} aria-label="Propose from a description">
    <label htmlFor={`${id}-request`}>Describe a part or joint</label>
    <input id={`${id}-request`} name="propose-request" type="text" value={request} maxLength={500} autoComplete="off"
      placeholder="Mounting plate 80 x 60 mm with M4 holes"
      aria-describedby={problem ? `${id}-problem` : undefined}
      onChange={event => { setRequest(event.target.value); setProblem(''); }} />
    <fieldset>
      <legend>Recipe</legend>
      {recipes.map(item => <label key={item.id} className="recipe-choice">
        <input type="radio" name={`${id}-recipe`} checked={recipe === item.id} aria-labelledby={`${id}-${item.id}`}
          aria-describedby={`${id}-${item.id}-summary`}
          onChange={() => { setChosen(item.id); setProblem(''); }} />
        <span>
          <span id={`${id}-${item.id}`} className="recipe-name">{item.label}</span>
          <span id={`${id}-${item.id}-summary`} className="recipe-summary">{item.summary}</span>
        </span>
      </label>)}
    </fieldset>
    {problem && <p id={`${id}-problem`} className="propose-problem" role="alert">{problem}</p>}
    <button type="submit" className="is-primary">Propose</button>
  </form>;
}
