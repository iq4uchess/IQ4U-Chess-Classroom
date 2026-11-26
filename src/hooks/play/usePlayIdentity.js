import { useAuth } from "../../auth/AuthProvider";
import { useNavigate } from "react-router-dom";

export function usePlayIdentity() {
  const { user } = useAuth();
  const navigate = useNavigate();
  return { user, navigate };
}
