import { createContext, useContext } from 'react'

/**
 * Estilo formal (panel del docente): botones planos y compactos, esquinas sobrias, tipografía Inter.
 * Las pantallas de juego (YaguarQuiz en vivo, Mi aula) siguen con el estilo lúdico.
 */
export const FormalContext = createContext(false)
export const useFormal = () => useContext(FormalContext)
