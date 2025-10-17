// hooks/useOrders.js
import { useQuery } from "@tanstack/react-query";
import { getOrders } from "../api";

export function useOrders(from, to) {
  console.log(from, to);
  
  return useQuery({
    queryKey: ["orders", from, to],
    queryFn: () => getOrders(from, to),
    enabled: !!from && !!to,
    refetchOnWindowFocus: false,
    staleTime: 60_000,
  });
}
