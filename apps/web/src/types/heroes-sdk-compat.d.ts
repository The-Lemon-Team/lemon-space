import '@lemon/heroes-sdk';

declare module '@lemon/heroes-sdk' {
  interface ArenaActorCardDto {
    traits?: any;
  }
}

declare module '@lemon/heroes-sdk/dist/actors.seed' {
  interface ArenaActorCardDto {
    traits?: any;
  }
}
