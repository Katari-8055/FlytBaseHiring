import { useParams } from 'react-router-dom';
import { Review } from '../components/ReviewPanel';

/** A review link from the owner: the closed record and nothing else. */
export function ReviewPage() {
  const { token = '' } = useParams();
  return (
    <main className="review-page">
      <Review source={{ token }} />
    </main>
  );
}
